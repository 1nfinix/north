import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { applyWindowsNorth } from '../src/north-windows.ts'

function directory() {
  const root = mkdtempSync(join(tmpdir(), 'north-user-'))
  onTestFinished(() => { rmSync(root, { recursive: true, force: true }) })
  return root
}

function profile(development = true) {
  const lines = ['NORTH_ENVIRONMENT=' + (development ? 'development' : 'internal'), 'NORTH_LAN_ONLY=1', 'NORTH_DIRECT_NETWORK=192.']
  if (!development) lines.push('NORTH_PROXY_NETWORK=198.', 'NORTH_PROXY=http://proxy.invalid')
  for (const p of development ? ['NORTH_LLM', 'NORTH_LLM2', 'NORTH_LLM3'] : ['NORTH_LLM', 'NORTH_LLM2']) {
    for (const field of ['BASE_URL', 'PINNED_URL']) lines.push(p + '_' + field + '=https://model.invalid/v1')
    for (const entry of ['MODEL=fixture', 'DISPLAY_NAME=example', 'CONTEXT_WINDOW=100', 'MAX_TOKENS=20']) lines.push(p + '_' + entry)
  }
  lines.push((development ? 'NORTH_LLM3' : 'NORTH_LLM2') + '_API_KEY=fixture')
  return lines.join('\n')
}

it('defaults to external only on a fresh install and stops for legacy settings', () => {
  const user = directory()
  const legacy = directory()
  const env: NodeJS.ProcessEnv = { DSH_HOME: 'overridden', NORTH_PROXY: 'other' }
  applyWindowsNorth(env, user, legacy, {})
  expect(env.DSH_HOME).toBe(join(user, 'environments', 'external'))
  expect(env.NORTH_PROXY).toBeUndefined()
  writeFileSync(join(legacy, 'north.env'), 'old')
  expect(() => applyWindowsNorth(env, user, legacy, {})).toThrow('迁移')
  writeFileSync(join(user, 'north.env'), profile(false))
  expect(applyWindowsNorth(env, user, legacy, {})).toContain('检查网络')
  expect(env.NORTH_ENVIRONMENT).toBe('internal')
  expect(env.DSH_HOME).toBe(join(user, 'environments', 'internal'))
})

it('keeps the third model without identity and prefers the account file to inherited identity', () => {
  const user = directory()
  const env: NodeJS.ProcessEnv = { DEEPSEEK_API_KEY: 'ignored', NORTH_LLM3_HEADERS: 'ignored' }
  const file = join(user, 'north.env')
  const nets = { nic: [{ address: '192.0.2.8', family: 'IPv4' as const, mac: '00:11:22:33:44:55', internal: false, cidr: null, netmask: '' }] }
  writeFileSync(file, profile())
  expect(applyWindowsNorth(env, user, user, nets)).toContain('工号')
  expect(env.NORTH_IDENTITY_DISABLED).toBe('1')
  expect(env.NORTH_LLM3_API_KEY).toBe('fixture')
  expect(env.DEEPSEEK_API_KEY).toBeUndefined()
  writeFileSync(file, profile() + '\nNORTH_USER_ID=file')
  env.NORTH_USER_ID = 'inherited'
  expect(applyWindowsNorth(env, user, user, nets)).toBeUndefined()
  expect(env.NORTH_IDENTITY_DISABLED).toBeUndefined()
  expect(JSON.parse(env.NORTH_LLM_HEADERS!)).toEqual({ 'X-User-Id': 'file', 'X-Mac-Id': nets.nic[0]!.mac })
  expect(env.NORTH_LLM2_HEADERS).toBe(env.NORTH_LLM_HEADERS)
  expect(env.NORTH_LLM3_HEADERS).toBeUndefined()
})

it.each(['NORTH_LLM3_API_KEY', 'NORTH_LLM_MODEL', 'NORTH_LLM2_PINNED_URL', 'NORTH_DIRECT_NETWORK'])('refuses incomplete settings without echoing %s', (key) => {
  const user = directory()
  writeFileSync(join(user, 'north.env'), profile().replace(key + '=', '#'))
  expect(() => applyWindowsNorth({}, user, user, {})).toThrow(/^north: north.env: (?!.*fixture)/u)
})

it('refuses shared web and model origins, duplicate keys and invalid identity prefixes', () => {
  const user = directory()
  for (const extra of ['NORTH_WEB_ALLOWED_ORIGINS=https://model.invalid', 'NORTH_WEB_SEARCH_BASE_URL=https://model.invalid/tools',
    'NORTH_MAC_NETWORK=999.', 'NORTH_ENVIRONMENT=external', 'NORTH_PROXY=http://other.invalid']) {
    writeFileSync(join(user, 'north.env'), profile() + '\n' + extra)
    expect(() => applyWindowsNorth({}, user, user, {})).toThrow('north.env')
  }
})

it('drops inherited proxy settings and reports offline and identity failures together', () => {
  const user = directory()
  writeFileSync(join(user, 'north.env'), profile())
  const env: NodeJS.ProcessEnv = { HTTP_PROXY: 'other', no_proxy: '*', npm_config_proxy: 'other', NORTH_USER_ID: 'user', NORTH_MAC_ID: ' ' }
  const warning = applyWindowsNorth(env, user, user, {})
  expect(warning).toContain('网络')
  expect(warning).toContain('重启')
  expect(env.HTTP_PROXY ?? env.no_proxy ?? env.npm_config_proxy).toBeUndefined()
  expect(env.NORTH_IDENTITY_DISABLED).toBe('1')
})
