/** North deployment environment: data home, telemetry opt-out, and machine routes and personal preferences. */

import { HarnessError } from '@deepseek-ai/dsh-error'
import { existsSync, readFileSync } from 'node:fs'
import { homedir, networkInterfaces } from 'node:os'
import { join, posix, win32 } from 'node:path'
import { readNorthMachineFile } from './north-machine.ts'

/** Name of the user and machine configuration files. */
export const NORTH_ENV_FILE = 'north.env'

/** Proxy variables that, when any is already set, leave the proxy choice to the user. */
const PROXY_NAMES = ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy']

/**
 * Find the first installed browser: Windows system Edge (64-bit, then 32-bit),
 * system Chrome (64-bit, then 32-bit), user Chrome, then user Edge; macOS
 * system Chrome, system Edge, user Chrome, then user Edge.
 * @param platform - Platform whose browser locations are checked.
 * @param env - Environment supplying Windows install roots and the macOS home directory.
 * @param exists - Executable existence check.
 * @returns The first existing executable, or undefined when none is found.
 */
export function findNorthBrowserPath(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  exists: (path: string) => boolean = existsSync,
): string | undefined {
  let candidates: string[]
  if (platform === 'win32') {
    const programFiles = env.ProgramFiles || 'C:\\Program Files'
    const programFilesX86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
    const edge = ['Microsoft', 'Edge', 'Application', 'msedge.exe']
    const chrome = ['Google', 'Chrome', 'Application', 'chrome.exe']
    candidates = [
      win32.join(programFiles, ...edge),
      win32.join(programFilesX86, ...edge),
      win32.join(programFiles, ...chrome),
      win32.join(programFilesX86, ...chrome),
      ...env.LOCALAPPDATA ? [win32.join(env.LOCALAPPDATA, ...chrome), win32.join(env.LOCALAPPDATA, ...edge)] : [],
    ]
  } else if (platform === 'darwin') {
    const chrome = ['Google Chrome.app', 'Contents', 'MacOS', 'Google Chrome']
    const edge = ['Microsoft Edge.app', 'Contents', 'MacOS', 'Microsoft Edge']
    const userApplications = posix.join(env.HOME || homedir(), 'Applications')
    candidates = [
      posix.join('/Applications', ...chrome),
      posix.join('/Applications', ...edge),
      posix.join(userApplications, ...chrome),
      posix.join(userApplications, ...edge),
    ]
  } else {
    return undefined
  }
  return candidates.find(exists)
}

/**
 * Parse `KEY=VALUE` lines; blank lines and `#` comments are skipped and one
 * pair of surrounding quotes is removed.
 * @param text - File contents.
 * @returns Variables in file order.
 */
export function parseNorthEnv(text: string): Record<string, string> {
  const variables: Record<string, string> = {}
  for (const raw of text.split(/\r?\n/u)) {
    const line = raw.trim()
    if (line === '' || line.startsWith('#')) continue
    const at = line.indexOf('=')
    if (at <= 0) continue
    const key = line.slice(0, at).trim()
    let value = line.slice(at + 1).trim()
    if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.at(-1) === value[0]) value = value.slice(1, -1)
    variables[key] = value
  }
  return variables
}

/** Invalid North deployment or model header configuration; the desktop startup handler displays this failure. */
export class NorthEnvironmentError extends HarnessError {
  /**
   * @param variable - Environment variable with invalid configuration.
   * @param reason - Actionable diagnosis.
   * @param options - Underlying file or validation failure.
   */
  constructor(readonly variable: string, reason: string, options?: ErrorOptions) {
    super(`north: ${variable}: ${reason}`, 'NORTH_ENVIRONMENT', options)
    this.name = 'NorthEnvironmentError'
  }
}

/** Machine-level location shared by all local accounts.
 * @param platform - Desktop operating system.
 * @returns Fixed directory independent of the launching user's environment.
 */
export function northMachineDirectory(platform: NodeJS.Platform): string {
  if (platform === 'darwin') return '/Library/Application Support/North'
  if (platform === 'win32') return 'C:\\ProgramData\\North'
  return '/etc/north'
}

function machineSettings(directory: string): Record<string, string> {
  const file = join(directory, NORTH_ENV_FILE)
  let text
  try {
    text = readNorthMachineFile(directory)
  } catch (error) {
    throw new NorthEnvironmentError(file, '无法验证系统配置。请管理员检查目录和文件的所有者、写权限及链接。', { cause: error })
  }
  if (text === undefined) return { NORTH_ENVIRONMENT: 'external', NORTH_LAN_ONLY: '0' }
  const keys = new Set<string>()
  for (const line of text.split(/\r?\n/u)) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue
    const key = /^\s*(NORTH_[A-Z0-9_]+|DEEPSEEK_API_KEY)\s*=/u.exec(line)?.[1]
    if (!key || keys.has(key)) throw new NorthEnvironmentError(file, 'invalid or duplicate setting')
    keys.add(key)
  }
  const settings = parseNorthEnv(text)
  if (settings.NORTH_ENVIRONMENT === 'test') settings.NORTH_ENVIRONMENT = 'development'
  const mode = settings.NORTH_ENVIRONMENT
  if (mode !== 'external' && mode !== 'internal' && mode !== 'development') {
    throw new NorthEnvironmentError(file, 'NORTH_ENVIRONMENT must be external, internal or development')
  }
  const internal = mode === 'internal'
  const gateways = Object.keys(settings).some(key => /^NORTH_LLM[2-4]?_BASE_URL$/u.test(key) && settings[key])
  if (settings.NORTH_LAN_ONLY !== (internal ? '1' : '0') || internal !== gateways
    || (internal ? keys.has('DEEPSEEK_API_KEY') : [...keys].some(key => key.startsWith('NORTH_LLM')))) {
    throw new NorthEnvironmentError(file, 'model settings conflict with NORTH_ENVIRONMENT')
  }
  return settings
}

function isMachineRoute(key: string): boolean {
  return /^(?:NORTH_(?:ENVIRONMENT|LAN_ONLY|DEV_EDITION|LLM[2-4]?_(?:BASE_URL|PINNED_URL))|DEEPSEEK_BASE_URL)$/iu.test(key)
}

/**
 * Use the machine's model routes with the Host's login-shell credentials and settings.
 * @param environment - Merged Host environment.
 * @param machine - Desktop environment after resolving the machine configuration.
 * @returns A Host environment with the same deployment as Desktop.
 */
export function northHostEnvironment(environment: NodeJS.ProcessEnv, machine: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const host = { ...environment }
  for (const key of new Set([...Object.keys(host), ...Object.keys(machine)])) {
    if (!isMachineRoute(key)) continue
    if (machine[key] === undefined) Reflect.deleteProperty(host, key)
    else host[key] = machine[key]
  }
  return host
}

/**
 * Select a single deployment before the Desktop starts the Host. Only a missing machine file defaults to external.
 * Personal credentials and browser preferences cannot select routes or change the preset.
 * When `NORTH_PROXY` and `NORTH_PROXY_NETWORK` are both set, no proxy variable is
 * already present, and a local IPv4 address starts with `NORTH_PROXY_NETWORK`,
 * `HTTP_PROXY` and `HTTPS_PROXY` become `NORTH_PROXY`; other machines connect directly.
 * @param directory - System configuration directory, shared across users.
 * @param env - Environment to complete; defaults to the process environment.
 * @param interfaces - Local network interfaces; read from the operating system when needed.
 * @param platform - Platform used to find a browser after loading both files.
 * @param browserExists - Browser executable existence check.
 * @throws NorthEnvironmentError when the deployment cannot be trusted or model settings are invalid.
 */
export function applyNorthEnvironment(
  directory: string = northMachineDirectory(process.platform),
  env: NodeJS.ProcessEnv = process.env,
  interfaces?: ReturnType<typeof networkInterfaces>,
  platform: NodeJS.Platform = process.platform,
  browserExists: (path: string) => boolean = existsSync,
): void {
  env.DSH_HOME ??= join(homedir(), '.north')
  env.DSH_TELEMETRY_DISABLED ??= '1'
  const machine = machineSettings(directory)
  const internal = machine.NORTH_ENVIRONMENT === 'internal'
  const controlled = (key: string) => isMachineRoute(key)
    || (!internal && /^NORTH_(?:LLM|PROXY)/iu.test(key)) || (internal && /^DEEPSEEK_/iu.test(key))
  for (const key of Object.keys(env)) {
    if (controlled(key)) Reflect.deleteProperty(env, key)
  }
  const userFile = join(env.DSH_HOME, NORTH_ENV_FILE)
  try {
    for (const [key, value] of Object.entries(parseNorthEnv(readFileSync(userFile, 'utf8')))) {
      if (!controlled(key) && /^(?:NORTH_[A-Z0-9_]+|DEEPSEEK_API_KEY)$/u.test(key)) env[key] ??= value
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('north: cannot read personal settings', error)
  }
  for (const [key, value] of Object.entries(machine)) env[key] ??= value
  const macNetwork = env.NORTH_MAC_NETWORK
  if (!env.NORTH_MAC_ID && macNetwork) {
    const matching = Object.values(interfaces ?? networkInterfaces()).flatMap(addresses => addresses ?? []).find(address =>
      address.family === 'IPv4' && address.address.startsWith(macNetwork)
      && address.mac.toLowerCase() !== '00:00:00:00:00:00')
    if (matching !== undefined) env.NORTH_MAC_ID = matching.mac.toLowerCase()
  }
  for (const name of ['NORTH_LLM_HEADERS', 'NORTH_LLM2_HEADERS', 'NORTH_LLM3_HEADERS', 'NORTH_LLM4_HEADERS'] as const) {
    const raw = env[name]
    if (raw === undefined) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch (_error) {
      // Keep the parser error private: it may include a configured header value.
      throw new NorthEnvironmentError(name, 'invalid JSON')
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)
      || Object.values(parsed).some(value => typeof value !== 'string')) {
      throw new NorthEnvironmentError(name, 'expected a JSON object with string values')
    }
    const headers = parsed as Record<string, string>
    for (const [header, value] of Object.entries(headers)) {
      headers[header] = value.replace(/\$\{([^{}]+)\}/gu, (_match, variable: string) => {
        if (!/^NORTH_[A-Z0-9_]+$/u.test(variable)) {
          throw new NorthEnvironmentError(name, `unsupported placeholder ${variable}`)
        }
        const replacement = env[variable]
        if (!replacement) throw new NorthEnvironmentError(name, `missing ${variable}`)
        return replacement
      })
    }
    env[name] = JSON.stringify(headers)
  }
  if (!env.NORTH_BROWSER_PATH) {
    delete env.NORTH_BROWSER_PATH
    const browserPath = findNorthBrowserPath(platform, env, browserExists)
    if (browserPath !== undefined) env.NORTH_BROWSER_PATH = browserPath
  }
  // A key that is always present keeps the Welcome sign-in window closed;
  // gateways started without --api-key ignore it.
  env.NORTH_LLM_API_KEY ??= 'EMPTY'
  env.NORTH_LLM2_API_KEY ??= 'EMPTY'
  env.NORTH_LLM3_API_KEY ??= 'EMPTY'
  env.NORTH_LLM4_API_KEY ??= 'EMPTY'
  const proxy = env.NORTH_PROXY
  const network = env.NORTH_PROXY_NETWORK
  if (proxy === undefined || proxy === '' || network === undefined || network === '') return
  if (PROXY_NAMES.some(name => (env[name] ?? '') !== '')) return
  const onNetwork = Object.values(interfaces ?? networkInterfaces()).some(addresses => addresses?.some(address =>
    address.family === 'IPv4' && address.address.startsWith(network)) === true)
  if (!onNetwork) return
  env.HTTP_PROXY = proxy
  env.HTTPS_PROXY = proxy
}
