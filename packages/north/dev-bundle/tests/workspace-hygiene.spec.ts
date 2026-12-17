import { Context } from '@deepseek-ai/cordis'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import * as plugin from '../src/index.ts'
import { ScratchStore } from '../src/scratch-store.ts'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

type Handler = (request: object, response: object, peer?: object) => Promise<void>
type Resolver = (input: object) => { DSH_WORK?: string; DSH_WORKSPACE?: string }

async function setup(enabled = true, registered = true, damaged = false) {
  const parent = realpathSync.native(mkdtempSync(join(tmpdir(), 'north-hygiene-')))
  const root = join(parent, 'managed')
  const workspace = join(parent, 'project')
  mkdirSync(workspace)
  const ctx = new Context()
  onTestFinished(async () => {
    await ctx.fiber.dispose()
    rmSync(parent, { recursive: true, force: true })
  })
  const agent = { session: {}, ctx }
  const policy = { mode: 'danger-full-access', workspaceRoot: workspace }
  let handler: Handler
  let resolve: Resolver
  const registry: { path: string; id?: string }[] = [{ path: workspace }]
  const revoke = vi.fn()
  const preset = vi.fn(() => 'office')
  const acl = vi.fn<() => string | undefined>()
  ctx.provide('sandbox', { sessionTempDirectory: acl } as never)
  ctx.provide('sandboxPolicy', { resolve: () => policy, registerWritableRoot: () => revoke } as never)
  ctx.provide('shellEnv', { register(entry: { resolve: Resolver }) { resolve = entry.resolve } } as never)
  ctx.provide('webServer', { register(route: { handler: Handler }) { handler = route.handler; return () => {} } } as never)
  if (registered) ctx.provide('workspaceRegistry', { list: () => registry } as never)
  ctx.provide('agentPresets', { composedPreset: preset } as never)
  const store = new ScratchStore(root, () => true)
  if (!enabled) await store.configure({ enabled, days: 7 })
  if (damaged) {
    mkdirSync(root)
    writeFileSync(join(root, 'settings.json'), '{')
  }
  await ctx.plugin(plugin, { scratchRoot: root, headers: ['X-Session'], lanOnly: '0' }).await()
  async function http(method = 'GET', headers: Record<string, string> = {}, kind = 'owner') {
    let code = 0
    let data: { candidates?: string[]; unavailable?: string[]; bytes?: number; removed?: number; protected?: number } = {}
    const response = {
      writeHead(status: number) { code = status; return response },
      end(body?: string) { if (body) data = JSON.parse(body) as typeof data },
    }
    await handler({ method, headers }, response, kind ? { principal: { kind } } : undefined)
    return { code, ...data }
  }
  const run = (name: string, local = true) => ctx.waterfall('tools/execute',
    { agent, name, environment: local ? undefined : 'remote' } as never, async () => ({} as never))
  const check = (name: string, args: object, local = true) => ctx.waterfall('tools/pre-execute',
    { agent, name, arguments: args, environment: local ? undefined : 'remote' } as never, async () => ({ kind: 'allow' } as never))
  const stop = () => ctx.serial('agent/turn-stopping', { agent } as never)
  const env = (input: object = { agent }) => resolve(input)
  const close = (session = agent.session) => { ctx.emit('session/disposed', session as never) }
  return { http, run, check, stop, close, env, policy, workspace, store, registry, preset, revoke, root, acl }
}

it('reports new root scripts and caches without touching existing files or normal deliverables', async () => {
  const { http, run, stop, workspace, close, env, revoke } = await setup()
  writeFileSync(join(workspace, 'source.py'), 'keep')
  await stop()
  await run('bash', false)
  expect(env({})).toEqual({})
  expect(env({ environment: 'remote' })).toEqual({})
  expect(env()).toEqual({ DSH_WORKSPACE: workspace })
  await run('bash')
  await run('pwsh')
  expect(env().DSH_WORK).toBeTruthy()
  for (const name of ['unusual.py', 'draft.tmp', 'data.json', 'report.pdf']) writeFileSync(join(workspace, name), '')
  mkdirSync(join(workspace, '__pycache__'))
  await stop()
  expect((await http()).candidates).toEqual(['__pycache__', 'data.json', 'draft.tmp', 'unusual.py'].map(name => join(workspace, name)))
  expect(existsSync(join(workspace, 'unusual.py'))).toBe(true)
  close({})
  expect((await http()).candidates).toHaveLength(4)
  close()
  expect((await http()).candidates).toEqual([])
  expect(revoke).toHaveBeenCalledOnce()
})

it('guards office patch additions and moves, preserving existing files and coding writes', async () => {
  const { check, workspace, env, preset, root } = await setup()
  await expect(check('write', { file_path: 'tmp-test.py' }, false)).resolves.toMatchObject({ kind: 'allow' })
  await expect(check('read', {})).resolves.toMatchObject({ kind: 'allow' })
  await expect(check('write', { file_path: 'scripts/check.py' })).resolves.toMatchObject({ kind: 'deny' })
  for (const op of ['Add File', 'Move to']) {
    await expect(check('apply_patch', { input: '*** ' + op + ': draft.tmp\n+test' })).resolves.toMatchObject({ kind: 'deny' })
  }
  await expect(check('apply_patch', { input: '*** Update File: report.md' })).resolves.toMatchObject({ kind: 'allow' })
  await expect(check('apply_patch', {})).resolves.toMatchObject({ kind: 'allow' })
  writeFileSync(join(workspace, 'check.py'), '')
  for (const file_path of ['check.py', 'final.md', '../scratch-test.py']) {
    await expect(check('write', { file_path })).resolves.toMatchObject({ kind: 'allow' })
  }
  const link = join(workspace, 'alias')
  symlinkSync(env().DSH_WORK!, link, 'junction')
  for (const path of [link, root]) await expect(check('present', { files: [{ path }] })).resolves.toMatchObject({ kind: 'deny' })
  await expect(check('present', { files: [{}, { path: 'report.pdf' }] })).resolves.toMatchObject({ kind: 'allow' })
  await expect(check('present', {})).resolves.toMatchObject({ kind: 'allow' })
  preset.mockReturnValue('standard')
  await expect(check('write', { file_path: 'check.tmp' })).resolves.toMatchObject({ kind: 'allow' })
})

it('archives an unrelated expired tree while reporting a missing workspace and protecting an overlapping one', async () => {
  const { http, registry, store, workspace } = await setup()
  const selected = store.allocate()
  const expired = store.allocate()
  writeFileSync(join(selected.directory, 'test'), 'abc')
  selected.close()
  expired.close()
  const missing = join(workspace, 'offline')
  registry.push({ path: missing }, { path: selected.directory })
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.now() + 9 * 86400000)
  expect(await http('POST', { 'x-north-workspace': 'cleanup' })).toMatchObject({
    code: 200, removed: 1, protected: 1, bytes: 3, unavailable: [missing],
  })
  expect(existsSync(selected.directory)).toBe(true)
  mkdirSync(missing)
  expect((await http()).unavailable).toEqual([])
})

it('keeps tools available without isolation until the owner replaces unreadable settings', async () => {
  const { run, http, env, check, root } = await setup(true, true, true)
  await run('bash')
  await run('read')
  expect(env().DSH_WORK).toBeUndefined()
  await expect(check('write', { file_path: 'draft.tmp' })).resolves.toMatchObject({ kind: 'allow' })
  expect((await http()).code).toBe(422)
  const reset = { 'x-north-workspace': 'reset' }
  expect((await http('POST', reset, 'guest')).code).toBe(403)
  expect(await http('POST', reset)).toMatchObject({ code: 200, days: 7, enabled: true })
  await run('bash')
  expect(env().DSH_WORK).toBeTruthy()
  writeFileSync(join(root, 'settings.json'), '{}')
  await run('bash')
  expect(env().DSH_WORK).toBeUndefined()
})

it('limits settings to same-site owner requests with valid fields', async () => {
  const { http, check, run, env, root } = await setup(false)
  await run('bash')
  expect(env().DSH_WORK).toBeUndefined()
  await expect(check('write', { file_path: 'check.tmp' })).resolves.toMatchObject({ kind: 'allow' })
  expect((await http('GET', {}, '')).code).toBe(403)
  expect((await http('GET', {}, 'guest')).code).toBe(403)
  expect((await http('DELETE')).code).toBe(405)
  expect((await http('POST')).code).toBe(403)
  expect((await http('POST', { 'x-north-workspace': 'cleanup', 'sec-fetch-site': 'cross-site' })).code).toBe(403)
  for (const days of ['0', '91', '1.5', '7']) {
    expect((await http('POST', { 'x-north-workspace': 'settings', 'x-north-days': days,
      'x-north-enabled': days === '7' ? 'invalid' : 'true' })).code).toBe(400)
  }
  for (const enabled of ['true', 'false']) {
    expect((await http('POST', { 'x-north-workspace': 'settings', 'x-north-days': '7', 'x-north-enabled': enabled })).code).toBe(200)
  }
  writeFileSync(join(root, 'settings.json'), '{}')
  expect((await http()).code).toBe(422)
})

it('releases writable access on mode changes and keeps runner scratch private', async () => {
  const { run, policy, env, acl, check, workspace, root } = await setup()
  policy.mode = 'read-only'
  await run('bash')
  expect(env().DSH_WORK).toBeUndefined()
  await expect(check('write', { file_path: 'draft.tmp' })).resolves.toMatchObject({ kind: 'allow' })
  policy.mode = 'workspace-write'
  vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
  await run('pwsh')
  expect(env().DSH_WORK).toBeUndefined()
  acl.mockReturnValue(join(workspace, 'private'))
  await run('pwsh')
  await run('pwsh')
  await expect(check('present', { files: [{ path: 'private/a' }] })).resolves.toMatchObject({ kind: 'deny' })
  policy.mode = 'danger-full-access'
  policy.workspaceRoot = root
  acl.mockReturnValue(undefined)
  await run('bash')
  expect(env().DSH_WORK).toBeUndefined()
})

it('keeps workspace review failures separate from tool results', async () => {
  const { run, stop, workspace, policy, revoke, close } = await setup()
  await run('read')
  renameSync(workspace, workspace + '-moved')
  await stop()
  await run('read')
  await stop()
  policy.workspaceRoot = workspace + '-moved'
  await run('bash')
  revoke.mockImplementation(() => { throw new Error('release failed') })
  close()
})

it('protects entries until the registry is ready and logs startup failures', async () => {
  const inventory = vi.spyOn(ScratchStore.prototype, 'inventory').mockRejectedValueOnce(new Error('offline'))
  const { store, http } = await setup(true, false)
  expect(inventory).toHaveBeenCalledWith(true)
  store.allocate()
  expect((await http()).protected).toBe(1)
})

it('updates the latest review independently for each workspace', async () => {
  const { run, stop, workspace, policy, http, registry } = await setup()
  const other = join(workspace, 'other')
  mkdirSync(other)
  registry.push({ path: other })
  for (const path of [workspace, other]) {
    policy.workspaceRoot = path
    await run('read')
    writeFileSync(join(path, 'draft.tmp'), '')
    await stop()
  }
  expect((await http()).candidates).toEqual([join(workspace, 'draft.tmp'), join(other, 'draft.tmp')])
  await run('read')
  await stop()
  expect((await http()).candidates).toEqual([join(workspace, 'draft.tmp')])
})

it('keeps I/O failures separate from settings corruption', async () => {
  const { root, http } = await setup(false)
  const reset = { 'x-north-workspace': 'reset' }
  expect(await http('POST', reset)).toMatchObject({ enabled: false })
  renameSync(join(root, 'settings.json'), join(root, 'saved'))
  mkdirSync(join(root, 'settings.json'))
  expect((await http('POST', reset)).code).toBe(500)
})

it('bounds each review and evicts the oldest workspaces before reporting', async () => {
  const { run, stop, workspace, policy, http, registry } = await setup()
  for (let index = 0; index < 5; index++) {
    const path = join(workspace, String(index))
    mkdirSync(path)
    registry.push({ path, id: String(index) })
    policy.workspaceRoot = path
    await run('read')
    for (let n = 0; n < 26; n++) writeFileSync(join(path, String(n) + '.tmp'), '')
    await stop()
    expect((await http()).candidates).toHaveLength(Math.min(100, (index + 1) * 25))
  }
  expect((await http()).candidates).not.toContain(join(workspace, '0', '0.tmp'))
  registry.splice(2, 1, { path: join(workspace, '1'), id: 'replacement' })
  expect((await http()).candidates).toHaveLength(75)
  registry.pop()
  expect((await http()).candidates).toHaveLength(50)
  registry.push({ path: policy.workspaceRoot, id: '4' })
  expect((await http()).candidates).toHaveLength(50)
  expect(existsSync(join(workspace, '0', '0.tmp'))).toBe(true)
})

it('discards a pending review when its session closes', async () => {
  const { run, stop, close, workspace, http } = await setup()
  await run('read')
  writeFileSync(join(workspace, 'draft.tmp'), '')
  const pending = stop()
  close()
  await pending
  expect((await http()).candidates).toEqual([])
})
