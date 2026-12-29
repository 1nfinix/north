/** Per-account Windows deployment. Only the selected file defines network routes. */
import { lstatSync, readFileSync } from 'node:fs'
import { homedir, networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { findNorthBrowserPath, northMachineDirectory, NorthEnvironmentError, parseNorthEnv } from './north-env.ts'

function fail(reason: string): never {
  throw new NorthEnvironmentError('north.env', reason)
}

function present(path: string, directory = false): boolean {
  try {
    const info = lstatSync(path, { throwIfNoEntry: false })
    if (!info) return false
    if (directory ? info.isDirectory() : info.isFile()) return true
  } catch {
    return fail('无法检查配置权限，请检查用户配置和旧系统配置。')
  }
  return fail('配置文件或目录类型异常，请检查链接。')
}

function settings(root: string, legacy: string): Record<string, string> {
  const file = join(root, 'north.env')
  let text = ''
  const exists = present(root, true) && present(file)
  if (exists) {
    try {
      text = readFileSync(file, 'utf8')
    } catch {
      return fail('无法读取用户配置，请检查文件权限。')
    }
  }
  const keys = new Set<string>()
  for (const raw of text.split(/\r?\n/u)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const key = /^(NORTH_[A-Z0-9_]+|DEEPSEEK_API_KEY)\s*=/u.exec(line)?.[1]
    if (!key || keys.has(key)) fail('配置项重复或格式错误。')
    keys.add(key)
  }
  const values = parseNorthEnv(text)
  if (!values.NORTH_ENVIRONMENT || !values.NORTH_LAN_ONLY) {
    if (present(legacy, true) && present(join(legacy, 'north.env'))) {
      fail('检测到旧版系统配置，请先迁移到 %USERPROFILE%\\.north\\north.env。')
    }
    if (exists && (!keys.size || [...keys].some(key => !['DEEPSEEK_API_KEY', 'NORTH_BROWSER_PATH', 'NORTH_USER_ID', 'NORTH_MAC_ID'].includes(key)))) {
      fail('请检查 NORTH_ENVIRONMENT 和 NORTH_LAN_ONLY。')
    }
    return { ...values, NORTH_ENVIRONMENT: 'external', NORTH_LAN_ONLY: '0' }
  }
  if (values.NORTH_ENVIRONMENT === 'external') {
    if (values.NORTH_LAN_ONLY !== '0' || [...keys].some(key => /^NORTH_(?:LLM|PROXY|DIRECT_NETWORK)/u.test(key))) {
      fail('外网环境存在冲突的模型或代理配置。')
    }
  } else if (!['development', 'internal'].includes(values.NORTH_ENVIRONMENT) || values.NORTH_LAN_ONLY !== '1'
    || keys.has('DEEPSEEK_API_KEY')) fail('环境与模型来源冲突，请检查部署配置。')
  return values
}

function endpoint(value: string | undefined): URL {
  const url = value && URL.parse(value)
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    return fail('请检查服务地址的协议、主机和路径。')
  }
  return url
}

function validateRoutes(values: Record<string, string>, development: boolean): void {
  const prefixes = ['NORTH_LLM', 'NORTH_LLM2']
  if (development) prefixes.push('NORTH_LLM3')
  for (const name of Object.keys(values)) {
    if (name.startsWith('NORTH_LLM') && !prefixes.includes(name.split('_').slice(0, 2).join('_'))) fail('存在多余模型线路。')
  }
  const origins = new Set<string>()
  for (const prefix of prefixes) {
    const base = values[prefix + '_BASE_URL']
    if (!base || base !== values[prefix + '_PINNED_URL'] || !values[prefix + '_MODEL'] || !values[prefix + '_DISPLAY_NAME']) {
      fail(prefix + ' 缺少模型信息或固定网关不一致。')
    }
    origins.add(endpoint(base).origin)
    for (const key of ['_CONTEXT_WINDOW', '_MAX_TOKENS']) {
      const n = Number(values[prefix + key])
      if (!Number.isSafeInteger(n) || n <= 0) fail(prefix + key + ' 应为正整数。')
    }
  }
  if (!values[development ? 'NORTH_LLM3_API_KEY' : 'NORTH_LLM2_API_KEY']) fail('默认模型缺少 API Key。')
  const prefixValid = (prefix = '') => /^(?:0|[1-9][0-9]{0,2})\.$/u.test(prefix) && Number.parseInt(prefix, 10) <= 255
  if (values.NORTH_MAC_NETWORK && !prefixValid(values.NORTH_MAC_NETWORK)) fail('请检查 NORTH_MAC_NETWORK。')
  if (!prefixValid(values.NORTH_DIRECT_NETWORK)) {
    fail('请检查 NORTH_DIRECT_NETWORK。')
  }
  if (development) {
    if (values.NORTH_PROXY || values.NORTH_PROXY_NETWORK || values.NORTH_LLM3_HEADERS) fail('开发环境不能配置代理或第三条身份请求头。')
  } else {
    if (!prefixValid(values.NORTH_PROXY_NETWORK)
      || values.NORTH_PROXY_NETWORK === values.NORTH_DIRECT_NETWORK || endpoint(values.NORTH_PROXY).pathname !== '/') fail('请检查代理设置。')
  }
  for (const key of ['NORTH_WEB_SEARCH_BASE_URL', 'NORTH_WEB_FETCH_BASE_URL', 'NORTH_PLUGIN_MARKET_INDEX_URL', 'NORTH_PLUGIN_REGISTRY_URL']) {
    if (values[key] && origins.has(endpoint(values[key]).origin)) fail('服务与模型网关不能使用同一来源。')
  }
  for (const site of values.NORTH_WEB_ALLOWED_ORIGINS?.split(',') ?? []) {
    if (site.trim() && origins.has(endpoint(site.trim()).origin)) fail('网页与模型网关不能使用同一来源。')
    if (site.trim() && endpoint(site.trim()).pathname !== '/') fail('允许的网站只能填写协议、主机和端口。')
  }
}

/**
 * Load one account before Electron opens its data directories.
 * @param env - Desktop environment to populate.
 * @param root - Fixed account directory, independent of an inherited data home.
 * @param legacy - Previous machine directory, checked for migration only.
 * @param interfaces - Local interface snapshot for identity and startup diagnostics.
 * @returns A nonfatal warning when a configured model cannot be used.
 */
export function applyWindowsNorth(env: NodeJS.ProcessEnv = process.env, root = join(homedir(), '.north'),
  legacy = northMachineDirectory('win32'), interfaces = networkInterfaces()): string | undefined {
  const values = settings(root, legacy)
  const mode = values.NORTH_ENVIRONMENT ?? fail('缺少环境标识。')
  const user = values.NORTH_USER_ID?.trim() || env.NORTH_USER_ID?.trim()
  const mac = values.NORTH_MAC_ID?.trim() || env.NORTH_MAC_ID?.trim()
  const browser = values.NORTH_BROWSER_PATH || env.NORTH_BROWSER_PATH
  for (const key of Object.keys(env)) {
    if (/^NORTH_/iu.test(key) || (/^DEEPSEEK_/iu.test(key) && !(mode === 'external' && key === 'DEEPSEEK_API_KEY'))) Reflect.deleteProperty(env, key)
  }
  Object.assign(env, values)
  delete env.NORTH_IDENTITY_DISABLED
  delete env.NORTH_WINDOWS_RESTRICTED
  env.DSH_HOME = join(root, 'environments', mode)
  env.DSH_TELEMETRY_DISABLED = '1'
  const path = browser || findNorthBrowserPath('win32', env)
  if (path) env.NORTH_BROWSER_PATH = path
  if (mode === 'external') return
  for (const field of ['NORTH_WEB_SEARCH', 'NORTH_WEB_FETCH']) {
    if (values[field + '_BASE_URL']) env[field + '_API_KEY'] ||= 'EMPTY'
    else Reflect.deleteProperty(env, field + '_API_KEY')
  }
  const development = mode === 'development'
  validateRoutes(values, development)
  env.NORTH_WINDOWS_RESTRICTED = '1'
  for (const key of Object.keys(env)) {
    if (/^(?:(?:npm_config_|pnpm_config_)?(?:(?:https?|all|no)_)?proxy|NODE_USE_ENV_PROXY)$/iu.test(key)) Reflect.deleteProperty(env, key)
  }
  const directNetwork = values.NORTH_DIRECT_NETWORK ?? fail('缺少直连网段。')
  const proxyNetwork = values.NORTH_PROXY_NETWORK
  const addresses = Object.values(interfaces).flatMap(list => list ?? []).filter(item => item.family === 'IPv4' && !item.internal)
  const direct = addresses.find(item => item.address.startsWith(directNetwork))
  const proxy = !development && proxyNetwork && addresses.some(item => item.address.startsWith(proxyNetwork))
  let warning = direct || proxy ? undefined : '当前网络不支持模型访问，请检查网络。本地功能仍可使用。'
  env.NORTH_LLM_API_KEY ||= 'EMPTY'
  if (development) {
    env.NORTH_LLM2_API_KEY ||= 'EMPTY'
    const validMac = (value: string) => /^(?:[a-f0-9]{2}[:-]){5}[a-f0-9]{2}$/iu.test(value) && /[1-9a-f]/iu.test(value)
    const detected = addresses.find(item => validMac(item.mac) && item.address.startsWith(values.NORTH_MAC_NETWORK || directNetwork))
    const identity = mac || detected?.mac
    if (!user || /[^ -~]/u.test(user) || !identity || !validMac(identity)) {
      env.NORTH_IDENTITY_DISABLED = '1'
      warning = (warning ?? '') + '缺少工号或网卡信息，前两条线路已停用。请在联网并补齐身份后重启。'
    }
    for (const key of ['NORTH_LLM_HEADERS', 'NORTH_LLM2_HEADERS']) {
      if (env.NORTH_IDENTITY_DISABLED) Reflect.deleteProperty(env, key)
      else env[key] = JSON.stringify({ 'X-User-Id': user, 'X-Mac-Id': identity })
    }
  }
  return warning
}
