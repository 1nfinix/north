/** Session scratch directories for North's local desktop tools. */
import { existsSync, realpathSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { Session } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-sandbox'
import type {} from '@deepseek-ai/dsh-sandbox-policy'
import type {} from '@deepseek-ai/dsh-shell-env'
import type {} from '@deepseek-ai/dsh-tools'

import { contains, ScratchStore } from './scratch-store.ts'
import { registerScratchRoute } from './scratch-route.ts'

const perWorkspaceLimit = 25
const candidateLimit = 100
const temporary = /^(?:[._-]?(?:tmp|temp|scratch)[._-].+|.+\.(?:tmp|temp|pyc))$/iu
const intermediate = /^(?:(?:data|content-plan)\.json|(?:analyze|check|fix|generate|render|preview)(?:[-_].+)?\.(?:py|ps1|sh|js))$/iu
const review = /^(?:__pycache__|\.pytest_cache|\.cache|node_modules|.+\.(?:log|py|sh|ps1|js|mjs|cjs|bak))$/iu

function additions(args: object): string[] {
  if ('file_path' in args && typeof args.file_path === 'string') return [args.file_path]
  if (!('input' in args) || typeof args.input !== 'string') return []
  return Array.from(args.input.matchAll(/^\*\*\* (?:Add File|Move to): (.+)$/gmu), match => String(match[1]).trim())
}

interface Scratch {
  workspace: string
  directory: string
  release: () => void
}

function presentedPaths(args: unknown): string[] {
  if (!args || typeof args !== 'object' || !('files' in args) || !Array.isArray(args.files)) return []
  return args.files.flatMap((file: unknown) =>
    file && typeof file === 'object' && 'path' in file && typeof file.path === 'string' ? [file.path] : [])
}

/**
 * Share a private scratch path across one Session's shell and file tools.
 * @param lanOnly - Whether the profile limits model calls to configured LAN routes.
 * @param root - Profile-specific private scratch root.
 * @param ctx - North profile scope with local sandbox, policy and shell services.
 */
export function registerWorkspaceHygiene(ctx: Context, root: string, lanOnly: boolean): void {
  const sessions = new Map<Session, Scratch>()
  let disposed = false
  const unavailable = new Set<string>()
  const baselines = new Map<Session, { workspace: string; names: Promise<Set<string> | undefined> }>()
  const candidates = new Map<string, { session: Session; workspaceId: string | undefined; paths: string[] }>()
  function workspaceRegistry() {
    return ctx.get('workspaceRegistry') as { list(): readonly { path: string; id: string }[] } | undefined
  }
  function overlaps(workspace: string, directory: string): boolean {
    if (contains(directory, workspace) || contains(workspace, directory)) return true
    try {
      const physical = realpathSync.native(workspace)
      unavailable.delete(workspace)
      return contains(directory, physical) || contains(physical, directory)
    } catch (error) {
      unavailable.add(workspace)
      // Registry paths are canonical. A missing unrelated path cannot contain this live directory.
      return (error as NodeJS.ErrnoException).code !== 'ENOENT'
    }
  }
  const store = new ScratchStore(root, (directory) => {
    const registry = workspaceRegistry()
    if (disposed || !registry) return false
    return !registry.list().some(item => overlaps(item.path, directory))
      && !Array.from(sessions.values()).some(item => overlaps(item.workspace, directory))
  })
  ctx.inject(['webServer'], (scope) => {
    registerScratchRoute(scope, store, () => {
      const registered = workspaceRegistry()?.list()
      const paths: string[] = []
      for (const [workspace, entry] of candidates) {
        if (registered && !registered.some(item => item.path === workspace && item.id === entry.workspaceId)) candidates.delete(workspace)
        else paths.push(...entry.paths)
      }
      return { unavailable: [...unavailable], candidates: paths, lanOnly }
    })
  })
  function enabled(): boolean {
    try {
      return store.preferences().enabled
    } catch (error) {
      ctx.logger.warn(`North scratch isolation unavailable: ${String(error)}`)
      return false
    }
  }
  if (enabled()) {
    void store.inventory(true).catch((error: unknown) => { ctx.logger.warn(`North scratch cleanup: ${String(error)}`) })
  }
  function release(session: Session): void {
    const entry = sessions.get(session)
    sessions.delete(session)
    try {
      entry?.release()
    } catch (error) {
      ctx.logger.warn(`North scratch release: ${String(error)}`)
    }
  }
  ctx.on('session/disposed', (session) => {
    baselines.delete(session)
    for (const [workspace, entry] of candidates) {
      if (entry.session === session) candidates.delete(workspace)
    }
    release(session)
  })
  ctx.effect(() => () => {
    disposed = true
    baselines.clear()
    candidates.clear()
    for (const session of sessions.keys()) release(session)
  })

  ctx.shellEnv.register({
    name: 'north-workspace-hygiene',
    variables: {
      DSH_WORK: { description: 'Private temporary directory for scripts, previews and intermediate files. Never present files here.' },
      DSH_WORKSPACE: { description: 'Workspace for source files and final deliverables.' },
    },
    resolve({ agent, environment }) {
      if (environment !== undefined || !agent) return {}
      const { session } = agent
      const { workspaceRoot, mode } = ctx.sandboxPolicy.resolve({ session })
      const scratch = sessions.get(session)
      if (mode === 'read-only' || scratch?.workspace !== workspaceRoot) return { DSH_WORKSPACE: workspaceRoot }
      return { DSH_WORK: scratch.directory, DSH_WORKSPACE: workspaceRoot }
    },
  })

  async function snapshot(workspace: string): Promise<Set<string> | undefined> {
    try {
      const names = await readdir(workspace)
      return new Set(names.filter(name => temporary.test(name) || intermediate.test(name) || review.test(name)))
    } catch (error) {
      ctx.logger.warn(`North workspace review: ${String(error)}`)
      return undefined
    }
  }
  ctx.on('agent/turn-stopping', async ({ agent }) => {
    const baseline = baselines.get(agent.session)
    if (!baseline) return
    const { session } = agent
    const { workspace } = baseline
    const before = await baseline.names
    const after = before && enabled() ? await snapshot(workspace) : undefined
    if (baselines.get(session) !== baseline) return
    baselines.delete(session)
    if (!before || !after) return
    const paths: string[] = []
    for (const name of after) {
      if (!before.has(name)) paths.push(join(workspace, name))
      if (paths.length === perWorkspaceLimit) break
    }
    candidates.delete(workspace)
    if (!paths.length) return
    const workspaceId = workspaceRegistry()?.list().find(item => item.path === workspace)?.id
    candidates.set(workspace, { session, workspaceId, paths })
    let total = 0
    for (const entry of candidates.values()) total += entry.paths.length
    for (const [oldest, entry] of candidates) {
      if (total <= candidateLimit) break
      candidates.delete(oldest)
      total -= entry.paths.length
    }
  })

  // Shell tools snapshot the sandbox policy before collecting their environment.
  ctx.on('tools/execute', async (exec, next) => {
    if (exec.environment === undefined && exec.agent) {
      const { session } = exec.agent
      if (exec.name === 'bash' || exec.name === 'pwsh') prepare(session)
      const { workspaceRoot, mode } = ctx.sandboxPolicy.resolve({ session })
      if (mode !== 'read-only' && enabled() && !overlaps(workspaceRoot, store.root)) {
        const previous = baselines.get(session)
        const baseline = previous?.workspace === workspaceRoot ? previous : { workspace: workspaceRoot, names: snapshot(workspaceRoot) }
        baselines.set(session, baseline)
        await baseline.names
      }
    }
    return next()
  })

  function prepare(session: Session): void {
    const policy = ctx.sandboxPolicy.resolve({ session })
    const workspace = policy.workspaceRoot
    const current = sessions.get(session)
    if (policy.mode === 'read-only' || !enabled()) {
      release(session)
      return
    }
    const acl = ctx.sandbox.sessionTempDirectory?.(policy)
    if (process.platform === 'win32' && policy.mode === 'workspace-write' && !acl) {
      release(session)
      return
    }
    if (current?.workspace === workspace && (!acl || current.directory === acl)) return
    release(session)
    if (!acl && overlaps(workspace, store.root)) return
    const entry = acl ? { directory: acl, close: undefined } : store.allocate()
    const { directory } = entry
    const revoke = ctx.sandboxPolicy.registerWritableRoot(session, directory)
    sessions.set(session, { workspace, directory, release: () => {
      revoke()
      entry.close?.()
    } })
  }

  ctx.on('tools/pre-execute', async (exec, next) => {
    if (exec.environment !== undefined || !exec.agent || (exec.name !== 'present' && exec.name !== 'write' && exec.name !== 'apply_patch')) return next()
    const session = exec.agent.session
    const { workspaceRoot } = ctx.sandboxPolicy.resolve({ session })
    const args = exec.arguments
    if (exec.name === 'present') {
      for (const path of presentedPaths(args)) {
        const file = resolve(workspaceRoot, path)
        const actual = existsSync(file) ? realpathSync.native(file) : file
        for (const directory of [store.root, ...Array.from(sessions.values(), entry => entry.directory)]) {
          if (contains(directory, actual) || contains(directory, file)) {
            return { kind: 'deny', reason: '请先把最终成果和必要依赖保存到工作区，再用 present 交付。' }
          }
        }
      }
    } else if (enabled() && args && typeof args === 'object') {
      const presets = ctx.get('agentPresets') as { composedPreset(scope: Context): string | undefined } | undefined
      if (presets?.composedPreset(exec.agent.ctx) !== 'office') return next()
      for (const path of additions(args)) {
        const file = resolve(workspaceRoot, path)
        const name = basename(file)
        if (!contains(workspaceRoot, file) || existsSync(file) || !(temporary.test(name) || intermediate.test(name))) continue
        if (!sessions.has(session)) prepare(session)
        if (!sessions.has(session)) return next()
        return { kind: 'deny', reason: '请先在 DSH_WORK 制作一次性文件。如用户要求交付此文件，请检查后从临时目录复制到工作区。' }
      }
    }
    return next()
  })
}
