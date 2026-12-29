import { Context } from '@deepseek-ai/cordis'
import { SessionId } from '@deepseek-ai/dsh-session'
import { expect, it, vi } from 'vitest'
import * as DevBundle from '../src/index.ts'

it('uses one Session id for every configured header and delegates without removing other headers', async () => {
  const ctx = new Context()
  try {
    const fiber = await ctx.plugin(DevBundle, { headers: ['X-Session-Id', 'x-session-affinity'] })
    let delegated = false
    ctx.on('llm-pi-ai/request-headers', (_request, headers, next) => {
      delegated = true
      headers.set('X-Other-Contributor', 'retained')
      return next()
    })
    const headers = new Headers({ 'X-Configured': 'retained' })
    const result = ctx.waterfall('llm-pi-ai/request-headers', {
      provider: 'north-lan', model: 'example-model-a', baseURL: 'https://example.com/v1',
      sessionId: SessionId('session-example'),
    }, headers, () => headers)
    expect(delegated).toBe(true)
    expect(result.get('X-Session-Id')).toBe('session-example')
    expect(result.get('x-session-affinity')).toBe('session-example')
    expect(result.get('X-Configured')).toBe('retained')
    expect(result.get('X-Other-Contributor')).toBe('retained')
    await fiber.dispose()
    const afterDispose = new Headers()
    ctx.waterfall('llm-pi-ai/request-headers', {
      provider: 'north-lan', model: 'example-model-a', baseURL: 'https://example.com/v1',
      sessionId: SessionId('session-example'),
    }, afterDispose, () => afterDispose)
    expect(afterDispose.has('X-Session-Id')).toBe(false)
  } finally {
    await ctx.fiber.dispose()
  }
})

it('gives calls without a Session id a distinct UUID per request', async () => {
  const ctx = new Context()
  try {
    await ctx.plugin(DevBundle, { headers: ['X-Session-Id', 'x-session-affinity'] })
    const request = { provider: 'north-lan', model: 'example-model-a', baseURL: 'https://example.com/v1' }
    const first = new Headers()
    const second = new Headers()
    ctx.waterfall('llm-pi-ai/request-headers', request, first, () => first)
    ctx.waterfall('llm-pi-ai/request-headers', request, second, () => second)
    const firstId = first.get('X-Session-Id')
    expect(firstId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u)
    expect(first.get('x-session-affinity')).toBe(firstId)
    expect(second.get('X-Session-Id')).not.toBe(firstId)
    expect(second.get('x-session-affinity')).toBe(second.get('X-Session-Id'))
  } finally {
    await ctx.fiber.dispose()
  }
})

it('blocks saved external models and changed LAN endpoints before dispatch', async () => {
  const ctx = new Context()
  try {
    vi.stubEnv('NORTH_LLM_BASE_URL', 'http://127.0.0.1/v1')
    vi.stubEnv('NORTH_LLM2_BASE_URL', 'http://[::1]/v1')
    vi.stubEnv('NORTH_LLM3_BASE_URL', undefined)
    vi.stubEnv('NORTH_LLM4_BASE_URL', undefined)
    await ctx.plugin(DevBundle, { headers: ['X-Session-Id'], lanOnly: '1' })
    const model = 'fixture'
    const dispatch = vi.fn(async function* () { yield* [] })
    const stream = (provider: string) => ctx.waterfall('llm/stream', { provider, model, messages: [] }, dispatch)
    expect(() => stream('deepseek-official')).toThrow('内网')
    expect(() => stream('north-lan-3')).toThrow('内网')
    expect(dispatch).not.toHaveBeenCalled()
    stream('north-lan')
    expect(dispatch).toHaveBeenCalledOnce()
    const send = (provider: string, baseURL: string) =>
      ctx.waterfall('llm-pi-ai/request-headers', { provider, model, baseURL }, new Headers(), () => new Headers())
    expect(() => send('north-lan', 'https://example.com/v1')).toThrow('地址')
    expect(() => send('external', 'http://127.0.0.1/v1')).toThrow('地址')
    expect(() => send('north-lan-2', 'http://[::1]/v1')).not.toThrow()
  } finally {
    vi.unstubAllEnvs()
    await ctx.fiber.dispose()
  }
})

it.each(['invalid', undefined, 'https://example.com', 'http://192.0.2.1', 'file:///tmp', 'http://a@127.0.0.1',
  'http://a:b@127.0.0.1', 'http://127.0.0.1?test', 'http://127.0.0.1#test', 'bad'])('rejects invalid LAN settings %s', async (value) => {
  const ctx = new Context()
  try {
    for (const suffix of ['', '2', '3', '4']) vi.stubEnv(`NORTH_LLM${suffix}_BASE_URL`, undefined)
    vi.stubEnv('NORTH_LLM_BASE_URL', value)
    expect(() => {
      DevBundle.apply(ctx, { headers: [], lanOnly: value === 'invalid' ? 'bad' : '1' })
    }).toThrow(/NORTH_/u)
  } finally {
    vi.unstubAllEnvs()
    await ctx.fiber.dispose()
  }
})

it('binds every configured slot to its approved URL, including the scheme, port and path', async () => {
  const ctx = new Context()
  const one = 'https://192.0.2.1:8080/v1'
  const two = 'https://192.0.2.2/v1'
  try {
    for (const [suffix, url] of [['', one], ['2', two], ['3', undefined], ['4', undefined]] as const) {
      vi.stubEnv(`NORTH_LLM${suffix}_BASE_URL`, url)
      vi.stubEnv(`NORTH_LLM${suffix}_PINNED_URL`, url)
    }
    const load = (lanOnly = '1') => { DevBundle.apply(ctx, { headers: [], lanOnly }) }
    expect(() => { load('0') }).toThrow('NORTH_LAN_ONLY')
    vi.stubEnv('NORTH_LLM3_BASE_URL', 'http://127.0.0.1')
    expect(load).toThrow('NORTH_LLM3_BASE_URL')
    vi.stubEnv('NORTH_LLM3_BASE_URL', undefined)
    for (const changed of [undefined, two, one + '/other', one.replace('8080', '80'), one.replace('https:', 'http:')]) {
      vi.stubEnv('NORTH_LLM_BASE_URL', changed)
      expect(load).toThrow('NORTH_LLM_BASE_URL')
    }
    vi.stubEnv('NORTH_LLM_BASE_URL', one)
    vi.stubEnv('NORTH_LLM_PINNED_URL', '')
    expect(load).toThrow('NORTH_LLM_BASE_URL')
    vi.stubEnv('NORTH_LLM_PINNED_URL', one)
    load()
    const send = (baseURL: string) => ctx.waterfall('llm-pi-ai/request-headers',
      { provider: 'north-lan', model: 'fixture', baseURL }, new Headers(), () => new Headers())
    expect(() => send(one)).not.toThrow()
    expect(() => send(two)).toThrow('地址')
  } finally {
    vi.unstubAllEnvs()
    await ctx.fiber.dispose()
  }
})

it.each(['external', 'development'])('rejects saved LAN selections on %s machines', async (mode) => {
  const ctx = new Context()
  try {
    vi.stubEnv('NORTH_ENVIRONMENT', mode)
    vi.stubEnv('NORTH_LLM_BASE_URL', 'http://127.0.0.1/v1')
    expect(() => { DevBundle.apply(ctx, { headers: [], lanOnly: '1' }) }).toThrow('不能使用内网模型')
    DevBundle.apply(ctx, { headers: [], lanOnly: '0' })
    const dispatch = vi.fn(async function* () { yield* [] })
    const stream = (provider: string) => ctx.waterfall('llm/stream', { provider, model: 'fixture', messages: [] }, dispatch)
    expect(() => stream('north-lan')).toThrow('外网')
    expect(dispatch).not.toHaveBeenCalled()
    stream('deepseek-official')
    expect(dispatch).toHaveBeenCalledOnce()
  } finally {
    vi.unstubAllEnvs()
    await ctx.fiber.dispose()
  }
})

it('accepts a pinned DNS gateway only for its selected model and active identity', async () => {
  const ctx = new Context()
  try {
    const baseURL = 'https://fixture.invalid/v1'
    vi.stubEnv('NORTH_ENVIRONMENT', 'development')
    vi.stubEnv('NORTH_WINDOWS_RESTRICTED', '1')
    vi.stubEnv('NORTH_IDENTITY_DISABLED', '1')
    for (const suffix of ['', '2', '3']) {
      vi.stubEnv(`NORTH_LLM${suffix}_BASE_URL`, baseURL)
      vi.stubEnv(`NORTH_LLM${suffix}_PINNED_URL`, baseURL)
      vi.stubEnv(`NORTH_LLM${suffix}_MODEL`, 'fixture')
    }
    DevBundle.apply(ctx, { headers: [], lanOnly: '1' })
    const send = (provider: string, model: string) =>
      ctx.waterfall('llm-pi-ai/request-headers', { provider, model, baseURL }, new Headers(), () => new Headers())
    expect(() => send('north-lan-3', 'fixture')).not.toThrow()
    expect(() => send('north-lan-3', 'other')).toThrow('地址')
    expect(() => send('north-lan-2', 'fixture')).toThrow('地址')
  } finally {
    vi.unstubAllEnvs()
    await ctx.fiber.dispose()
  }
})

it('refuses restricted startup without the gateway guard', () => {
  vi.stubEnv('NORTH_WINDOWS_RESTRICTED', '1')
  try {
    expect(() => { DevBundle.apply(new Context(), { headers: [], lanOnly: '0' }) }).toThrow('缺少指定')
  } finally {
    vi.unstubAllEnvs()
  }
})
