/** Windows desktop network restrictions, installed before the Host loads plugins. */
import os from 'node:os'
import type { EnvLookup } from './policy.ts'
import type { Dispatcher } from 'undici'

type Route = (url: URL, interfaces?: ReturnType<typeof os.networkInterfaces>) => 'direct' | 'proxy' | 'deny'

/**
 * Select a route on each dispatch so a network change also affects pooled clients.
 * @param env - Launch settings validated by the desktop.
 * @returns Resolver for a request URL and optional test network snapshot.
 */
export function northRoute(env: EnvLookup): Route {
  const read = (key: string) => env.get(key)?.value
  const modelOrigins = new Set<string>()
  const gateways = ['NORTH_LLM', 'NORTH_LLM2', 'NORTH_LLM3'].flatMap((prefix) => {
    const base = read(prefix + '_BASE_URL')
    if (base) modelOrigins.add(new URL(base).origin)
    if (read('NORTH_ENVIRONMENT') === 'development' && read('NORTH_IDENTITY_DISABLED') === '1' && prefix !== 'NORTH_LLM3') return []
    return base ? [new URL(base.replace(/\/+$/u, '') + '/chat/completions').href] : []
  })
  const direct = read('NORTH_DIRECT_NETWORK')
  const proxy = read('NORTH_ENVIRONMENT') === 'internal' && read('NORTH_PROXY_NETWORK')
  const sites = new Set((read('NORTH_WEB_ALLOWED_ORIGINS') ?? '').split(',').filter(item => item.trim()).map(item => new URL(item).origin))
  const services = ['NORTH_WEB_SEARCH_BASE_URL', 'NORTH_WEB_FETCH_BASE_URL', 'NORTH_PLUGIN_MARKET_INDEX_URL', 'NORTH_PLUGIN_REGISTRY_URL']
    .flatMap((key) => {
      const base = read(key)
      return base ? [new URL(base)] : []
    })
  return (url, interfaces = os.networkInterfaces()) => {
    if (url.username || url.password) return 'deny'
    if (gateways.includes(url.href)) {
      const ips = Object.values(interfaces).flatMap(items => items ?? [])
        .filter(item => item.family === 'IPv4' && !item.internal).map(item => item.address)
      if (proxy && ips.some(ip => ip.startsWith(proxy))) return 'proxy'
      return direct && ips.some(ip => ip.startsWith(direct)) ? 'direct' : 'deny'
    }
    if (modelOrigins.has(url.origin)) return 'deny'
    if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || sites.has(url.origin)) return 'direct'
    if (services.some(base => base.origin === url.origin && (base.pathname === url.pathname
      || url.pathname.startsWith(base.pathname.replace(/\/+$/u, '') + '/')))) return 'direct'
    return 'deny'
  }
}

/**
 * Keep direct and proxied connection pools separate. Never retry a rejected route directly.
 * @param env - Immutable Host launch settings.
 * @returns Dispatcher owning both pools.
 */
export async function northDispatcher(env: EnvLookup): Promise<Dispatcher> {
  const { Agent, ProxyAgent, Dispatcher: Base, errors } = await import('undici')
  const route = northRoute(env)
  const address = env.get('NORTH_PROXY')?.value
  const proxy = address ? new ProxyAgent({ uri: address, allowH2: false }) : undefined
  const direct = new Agent({ allowH2: false })
  class Routes extends Base {
    override async close(callback?: () => void): Promise<void> {
      await Promise.all([direct.close(), proxy?.close()])
      callback?.()
    }

    override async destroy(reason?: Error | null | (() => void), callback?: () => void): Promise<void> {
      const error = typeof reason === 'function' ? null : reason ?? null
      await Promise.all([direct.destroy(error), proxy?.destroy(error)])
      if (typeof reason === 'function') reason()
      else callback?.()
    }

    override dispatch(options: Dispatcher.DispatchOptions, handler: Dispatcher.DispatchHandler): boolean {
      const url = new URL(options.path, String(options.origin))
      if (url.origin !== new URL(String(options.origin)).origin) throw new errors.InvalidArgumentError('North 请求目标不一致。')
      const choice = route(url)
      if (choice === 'direct') return direct.dispatch(options, handler)
      if (choice === 'proxy' && proxy) return proxy.dispatch(options, handler)
      throw new errors.UndiciError('North 已阻止该连接，请检查当前网络和服务配置。')
    }
  }
  return new Routes()
}
