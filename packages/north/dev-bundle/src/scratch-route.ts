/** Owner-only settings for the profile's local working files. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import { InvalidScratchSettings, type ScratchStore } from './scratch-store.ts'

/**
 * Expose inventory, preferences and a bounded cleanup operation without accepting file paths.
 * @param ctx - Authenticated host scope.
 * @param report - Current owner-only workspace and model routing notices.
 * @param store - The profile's private directory owner.
 */
export function registerScratchRoute(ctx: Context, store: ScratchStore,
  report: () => { unavailable: string[]; candidates: string[]; lanOnly: boolean }): void {
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    auth: 'required',
    path: '/north-workspace-files',
    handler: async (req, res, peer) => {
      if (peer?.principal.kind !== 'owner') {
        res.writeHead(403).end()
        return
      }
      if (req.method !== 'GET' && req.method !== 'POST') {
        res.writeHead(405, { allow: 'GET, POST' }).end()
        return
      }
      const action = req.method === 'POST' ? req.headers['x-north-workspace'] : undefined
      if (req.method === 'POST' && (action !== 'cleanup' && action !== 'settings' && action !== 'reset' || req.headers['sec-fetch-site'] === 'cross-site')) {
        res.writeHead(403).end()
        return
      }
      try {
        if (action === 'settings') {
          const days = Number(req.headers['x-north-days'])
          const enabled = req.headers['x-north-enabled']
          if ((enabled !== 'true' && enabled !== 'false') || !Number.isInteger(days) || days < 1 || days > 90) {
            res.writeHead(400).end()
            return
          }
          await store.configure({ days, enabled: enabled === 'true' })
        }
        if (action === 'reset') await store.restoreDefaults()
        const status = await store.inventory(action === 'cleanup', true)
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        res.end(JSON.stringify({ ...status, ...report() }))
      } catch (error) {
        if (error instanceof InvalidScratchSettings) {
          res.writeHead(422).end()
          return
        }
        ctx.logger.warn(`North workspace files: ${String(error)}`)
        res.writeHead(500).end()
      }
    },
  }))
}
