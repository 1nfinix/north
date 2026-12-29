/** North development capability layer and request-local Session header contributor. */

import { HarnessError } from '@deepseek-ai/dsh-error'
import { randomUUID } from 'node:crypto'
import { BlockList, isIP } from 'node:net'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-llm-pi-ai'
import { registerWorkspaceHygiene } from './workspace-hygiene.ts'

/** Header names that receive the current Session id for each inference call. */
export interface Config {
  /** Non-empty HTTP header names; values come from request metadata, never this configuration. */
  headers: string[]
  /** Deployment setting read at profile startup. */
  lanOnly?: string
  /** Profile-local scratch storage, absent in header-only deployments. */
  scratchRoot?: string
}

/** Loader validation for the required header names. */
export const Config: z<Config> = z.object({
  lanOnly: z.string(),
  scratchRoot: z.string().min(1),
  headers: z.array(z.string().min(1)).min(1).required(),
})

/** Cordis plugin identity. */
export const name = 'north-dev-session-headers'
/** Header routing runs independently of the local workspace services. */
export const inject = []

function allowedGateways(flag: string | undefined): Map<string, string> | undefined {
  const slots = ['', '2', '3', '4'].map(suffix => ({
    suffix, key: `NORTH_LLM${suffix}_BASE_URL`, pin: process.env[`NORTH_LLM${suffix}_PINNED_URL`],
  }))
  const pinned = slots.some(slot => slot.pin !== undefined)
  if (pinned && flag !== '1') throw new HarnessError('Pinned gateways require NORTH_LAN_ONLY=1', 'NORTH_MODEL_CONFIG')
  if (flag === undefined || flag === '0') return undefined
  if (flag !== '1') throw new HarnessError('NORTH_LAN_ONLY must be 0 or 1', 'NORTH_MODEL_CONFIG')
  const networks = new BlockList()
  networks.addSubnet('10.0.0.0', 8)
  networks.addSubnet('172.16.0.0', 12)
  networks.addSubnet('192.168.0.0', 16)
  networks.addSubnet('127.0.0.0', 8)
  networks.addSubnet('fc00::', 7, 'ipv6')
  networks.addAddress('::1', 'ipv6')
  const gateways = new Map<string, string>()
  for (const { suffix, key, pin } of slots) {
    const raw = process.env[key]
    if (pinned && (pin !== raw || pin === '')) throw new HarnessError(`${key} must match its pinned gateway`, 'NORTH_MODEL_CONFIG')
    if (!raw) continue
    const url = URL.parse(raw)
    const host = url?.hostname.replace(/^\[|\]$/gu, '') ?? ''
    if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash
      || (!pinned && !isIP(host))) {
      throw new HarnessError(`${key} requires an approved HTTP(S) endpoint without credentials, query or fragment`, 'NORTH_MODEL_CONFIG')
    }
    if (!pinned && !networks.check(host, isIP(host) === 6 ? 'ipv6' : 'ipv4')) {
      throw new HarnessError(`${key} must use a private or loopback IP address in LAN-only mode`, 'NORTH_MODEL_CONFIG')
    }
    if (process.env.NORTH_ENVIRONMENT === 'development' && process.env.NORTH_IDENTITY_DISABLED === '1' && (suffix === '' || suffix === '2')) continue
    gateways.set(suffix ? 'north-lan-' + suffix : 'north-lan', url.href)
  }
  if (!gateways.size) throw new HarnessError('NORTH_LAN_ONLY requires a configured LAN gateway', 'NORTH_MODEL_CONFIG')
  return gateways
}

/**
 * Add one request identity to every configured header and delegate to later contributors.
 * Session-backed calls reuse their Session id; calls without one receive a fresh UUID per call.
 * @param ctx - Context with the pi-ai request-header waterfall.
 * @param config - Validated header names.
 */
export function apply(ctx: Context, config: Config): void {
  const gateways = allowedGateways(config.lanOnly)
  const development = process.env.NORTH_ENVIRONMENT === 'development'
  const restricted = process.env.NORTH_WINDOWS_RESTRICTED === '1'
  if ((restricted || process.env.NORTH_ENVIRONMENT === 'internal') && !gateways) {
    throw new HarnessError('缺少指定的模型线路，请检查部署配置。', 'NORTH_MODEL_CONFIG')
  }
  const external = process.env.NORTH_ENVIRONMENT === 'external' || (development && !process.env.NORTH_LLM3_BASE_URL)
  const models = new Map(['', '2', '3', '4'].map(suffix =>
    [suffix ? 'north-lan-' + suffix : 'north-lan', process.env[`NORTH_LLM${suffix}_MODEL`]] as const))
  const accepts = (provider: string, model: string) => gateways?.has(provider)
    && (models.get(provider) === model || (!restricted && !models.get(provider)))
  if (external && gateways) throw new HarnessError('North 外网或开发环境不能使用内网模型。', 'NORTH_MODEL_ROUTE')
  if (external) {
    ctx.on('llm/stream', (request, next) => {
      if (request.provider !== 'deepseek-official') throw new HarnessError('North 当前环境仅允许外网模型。', 'NORTH_MODEL_ROUTE')
      return next()
    })
  }
  if (gateways) {
    ctx.on('llm/stream', (request, next) => {
      if (!accepts(request.provider, request.model)) throw new HarnessError('North 仅允许内网模型，请切换到已配置的内网线路。', 'NORTH_MODEL_ROUTE')
      return next()
    })
  }
  const root = config.scratchRoot
  if (root) ctx.inject(['sandbox', 'sandboxPolicy', 'shellEnv'], (scope) => { registerWorkspaceHygiene(scope, root, !!gateways) })
  ctx.on('llm-pi-ai/request-headers', (request, headers, next) => {
    if (gateways && (!accepts(request.provider, request.model) || URL.parse(request.baseURL)?.href !== gateways.get(request.provider))) {
      throw new HarnessError('North 内网模型地址与启动配置不一致。', 'NORTH_MODEL_ROUTE')
    }
    const id = request.sessionId ?? randomUUID()
    for (const header of config.headers) headers.set(header, id)
    return next()
  })
}
