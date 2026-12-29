import { expect, it } from 'vitest'
import { northRoute } from '../src/north-dispatch.ts'
import { createRouteDispatcher } from '../src/install.ts'

function deployment(mode: string) {
  const values: Record<string, string> = {
    NORTH_WINDOWS_RESTRICTED: '1', NORTH_ENVIRONMENT: mode, NORTH_LLM_BASE_URL: 'https://gateway.invalid/v1',
    NORTH_DIRECT_NETWORK: '192.', NORTH_PROXY_NETWORK: '198.', NORTH_PROXY: 'http://proxy.invalid',
    HTTP_PROXY: 'http://other.invalid', NO_PROXY: '*', NORTH_WEB_ALLOWED_ORIGINS: 'https://allowed.invalid',
  }
  return { get: (key: string) => values[key] ? { value: values[key] } : undefined }
}

const gateway = new URL('https://gateway.invalid/v1/chat/completions')
function network(address: string) {
  return { nic: [{ family: 'IPv4' as const, internal: false, address, mac: '', netmask: '', cidr: null }] }
}

it('rechecks direct and proxy routes and denies unknown networks and unlisted destinations', () => {
  const route = northRoute(deployment('internal'))
  expect(route(gateway, network('192.0.2.1'))).toBe('direct')
  expect(route(gateway, network('198.51.100.1'))).toBe('proxy')
  expect(route(gateway, {})).toBe('deny')
  expect(route(new URL('https://allowed.invalid/page'), {})).toBe('direct')
  expect(route(new URL('https://allowed.invalid.other.invalid/'), {})).toBe('deny')
  expect(northRoute(deployment('development'))(gateway, network('198.51.100.2'))).toBe('deny')
})

it('denies external requests before connecting and closes both pools', async () => {
  const dispatcher = await createRouteDispatcher(deployment('internal'))
  try {
    await expect(dispatcher.request({ origin: 'https://other.invalid', path: '/', method: 'GET' })).rejects.toThrow('阻止')
  } finally {
    await dispatcher.close()
  }
})

it('does not publish disabled identity routes to the dispatcher', () => {
  const env = deployment('development')
  const route = northRoute({ get: key => key === 'NORTH_IDENTITY_DISABLED' ? { value: '1' } : env.get(key) })
  expect(route(gateway, network('192.0.2.1'))).toBe('deny')
})

it('never sends other paths on a model origin directly through a web rule', () => {
  const env = deployment('internal')
  const route = northRoute({ get: key => key === 'NORTH_WEB_ALLOWED_ORIGINS' ? { value: gateway.origin } : env.get(key) })
  expect(route(new URL(gateway.href + '?mode=other'), network('198.51.100.2'))).toBe('deny')
  expect(route(new URL('/models', gateway), network('192.0.2.8'))).toBe('deny')
})

it('restricts services to their configured origin and path prefix', () => {
  const base = deployment('internal')
  const route = northRoute({ get: key => key === 'NORTH_WEB_SEARCH_BASE_URL' ? { value: 'https://service.invalid/search' } : base.get(key) })
  expect(route(new URL('https://service.invalid/search'), {})).toBe('direct')
  expect(route(new URL('https://service.invalid/search/list'), {})).toBe('direct')
  expect(route(new URL('https://service.invalid/search-other'), {})).toBe('deny')
  expect(route(new URL('https://user@service.invalid/search'), {})).toBe('deny')
  expect(route(gateway, { removed: undefined })).toBe('deny')
})

it('rejects mismatched request origins and releases direct-only dispatchers through both destroy overloads', async () => {
  const env = deployment('development')
  const direct = { get: (key: string) => key === 'NORTH_PROXY' ? undefined : env.get(key) }
  const first = await createRouteDispatcher(direct)
  try {
    expect(() => first.dispatch({ origin: gateway.origin, path: '//other.invalid/', method: 'GET' }, {})).toThrow('目标')
  } finally {
    await first.destroy()
  }
  const second = await createRouteDispatcher(env)
  await new Promise<void>((resolve) => { second.destroy(() => { resolve() }) })
  const third = await createRouteDispatcher(direct)
  await new Promise<void>((resolve) => { third.destroy(new Error('shutdown'), () => { resolve() }) })
})
