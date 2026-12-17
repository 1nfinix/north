import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { lstat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { ScratchStore } from '../src/scratch-store.ts'

vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>()
  return { ...fs, lstat: vi.fn(fs.lstat) }
})

const roots: string[] = []
function setup(canRemove = () => true) {
  const parent = realpathSync.native(mkdtempSync(join(tmpdir(), 'north-store-test-')))
  roots.push(parent)
  return new ScratchStore(join(parent, 'managed'), canRemove)
}
afterEach(() => {
  vi.useRealTimers()
  for (const parent of roots.splice(0)) rmSync(parent, { recursive: true, force: true })
})

function later() {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.now() + 9 * 86400000)
}

it('previews and archives only inactive, expired directories with matching host records', async () => {
  const store = setup()
  const active = store.allocate()
  const old = store.allocate()
  const kept = store.allocate()
  const other = join(store.root, 'user-data')
  mkdirSync(other)
  writeFileSync(join(old.directory, 'draft.py'), 'example')
  writeFileSync(join(kept.directory, '.keep'), '')
  kept.close()
  old.close()
  expect((await store.inventory(true)).removed).toBe(0)
  later()
  expect(await store.inventory()).toMatchObject({ eligible: 1, bytes: 7, removed: 0 })
  expect(existsSync(old.directory)).toBe(true)
  expect((await store.inventory(true)).removed).toBe(1)
  expect(existsSync(old.directory)).toBe(false)
  expect(readFileSync(recovered(store, old.directory, 'draft.py'), 'utf8')).toBe('example')
  const archived = (await store.inventory(false, true)).archiveBytes
  expect(archived).toBeGreaterThanOrEqual(7)
  writeFileSync(join(other, 'large'), 'unrelated')
  symlinkSync(other, join(store.root, 'recovery-Ab1234'), 'junction')
  expect((await store.inventory(false, true)).archiveBytes).toBe(archived)
  expect((await store.inventory(true)).removed).toBe(0)
  for (const path of [active.directory, kept.directory, other]) expect(existsSync(path)).toBe(true)
})

it('preserves replaced directories, links and incomplete records', async () => {
  const store = setup()
  const replaced = store.allocate()
  replaced.close()
  renameSync(replaced.directory, replaced.directory + '-original')
  mkdirSync(replaced.directory)
  const linked = store.allocate()
  symlinkSync(replaced.directory, join(linked.directory, 'reference'), 'junction')
  linked.close()
  const damaged = store.allocate()
  damaged.close()
  writeFileSync(damaged.directory + '.json', '{')
  later()
  expect((await store.inventory(true)).removed).toBe(0)
  for (const path of [replaced.directory, linked.directory, damaged.directory]) expect(existsSync(path)).toBe(true)
})

it('persists settings and stops automatic cleanup while disabled', async () => {
  const store = setup()
  store.allocate().close()
  later()
  for (const days of [0, 91, 1.5]) await expect(store.configure({ enabled: true, days })).rejects.toThrow()
  const disabled = store.configure({ enabled: false, days: 1 })
  const cleanup = store.inventory(true)
  await disabled
  expect(await cleanup).toMatchObject({ enabled: false, removed: 0 })
  expect(await new ScratchStore(store.root, () => true).inventory(true)).toMatchObject({ enabled: false, days: 1, removed: 0 })
  await store.configure({ enabled: true, days: 30 })
  expect((await store.inventory()).eligible).toBe(0)
})

it('protects a selected workspace and queues overlapping inventory reads', async () => {
  const store = setup(() => false)
  const selected = store.allocate()
  selected.close()
  later()
  const snapshots = await Promise.all([store.inventory(true), store.inventory()])
  expect(snapshots.map(item => item.removed)).toEqual([0, 0])
  expect(existsSync(selected.directory)).toBe(true)
})

function recovered(store: ScratchStore, directory: string, file: string) {
  const archive = readdirSync(store.root).find(name => name.startsWith('recovery-'))
  expect(archive).toBeDefined()
  return join(store.root, archive!, basename(directory), file)
}

it.each(['rewrite', 'add', 'keep'])('preserves a nested change between scans (%s)', async (change) => {
  let scans = 0
  const store = setup(() => {
    if (++scans === 1) writeFileSync(join(nested, change === 'keep' ? '.keep' : change), 'after')
    return true
  })
  const entry = store.allocate()
  const nested = join(entry.directory, 'nested')
  mkdirSync(nested)
  writeFileSync(join(nested, 'rewrite'), 'before')
  entry.close()
  later()
  expect(await store.inventory(true)).toMatchObject({ removed: 0, protected: 1 })
  expect(readFileSync(join(nested, change === 'keep' ? '.keep' : change), 'utf8')).toBe('after')
})

it('keeps a last-moment write recoverable after the final scan', async () => {
  let checks = 0
  const store = setup(() => {
    if (++checks === 2) writeFileSync(join(entry.directory, 'draft'), 'late')
    return true
  })
  const entry = store.allocate()
  writeFileSync(join(entry.directory, 'draft'), 'old')
  entry.close()
  later()
  expect((await store.inventory(true)).removed).toBe(1)
  expect(readFileSync(recovered(store, entry.directory, 'draft'), 'utf8')).toBe('late')
})

it('pins an aliased parent before creating the cache and keeps the managed leaf physical', () => {
  const parent = setup().root
  mkdirSync(parent)
  const alias = parent + '-alias'
  symlinkSync(parent, alias, 'junction')
  const store = new ScratchStore(join(alias, 'cache', 'managed'), () => true)
  expect(store.root).toBe(join(parent, 'cache', 'managed'))
  const entry = store.allocate()
  expect(realpathSync.native(entry.directory)).toBe(entry.directory)
  entry.close()
})

it('rejects relative, redirected and malformed storage locations', async () => {
  expect(() => new ScratchStore('relative', () => true)).toThrow('absolute')
  const store = setup()
  const entry = store.allocate()
  const alias = store.root + '-alias'
  symlinkSync(store.root, alias, 'junction')
  expect(() => new ScratchStore(alias, () => true).preferences()).toThrow('physical')
  mkdirSync(join(store.root, 'settings.json'))
  expect(() => store.preferences()).toThrow('settings file')
  expect(existsSync(entry.directory)).toBe(true)
  const other = setup()
  const target = other.allocate()
  renameSync(target.directory + '.json', target.directory + '-original')
  mkdirSync(target.directory + '.json')
  expect((await other.inventory(true)).removed).toBe(0)
})

it('protects busy entries, but surfaces unexpected registry errors', async () => {
  const store = setup(() => { throw Object.assign(new Error('disk busy'), { code: 'EBUSY' }) })
  store.allocate()
  expect((await store.inventory()).protected).toBe(1)
  const broken = setup(() => { throw new Error('registry failure') })
  broken.allocate()
  await expect(broken.inventory()).rejects.toThrow('registry failure')
})

it('does not descend into a different filesystem', async () => {
  const store = setup()
  const entry = store.allocate()
  const mount = join(entry.directory, 'volume')
  mkdirSync(mount)
  entry.close()
  later()
  const stat = await lstat(mount, { bigint: true })
  const real = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
  vi.mocked(lstat).mockImplementation(async (path, options) => {
    if (path === mount) return Object.assign(stat, { dev: stat.dev + 1n })
    return real.lstat(path, options)
  })
  try {
    expect(await store.inventory(true)).toMatchObject({ protected: 1, removed: 0 })
  } finally {
    vi.mocked(lstat).mockReset()
  }
})

it('preserves successful archival and readable totals while another archive is unavailable', async () => {
  const store = setup()
  const item = store.allocate()
  writeFileSync(join(item.directory, 'draft.tmp'), 'draft')
  item.close()
  later()
  const broken = join(store.root, 'recovery-123456')
  mkdirSync(broken)
  const child = join(broken, 'missing')
  writeFileSync(child, 'data')
  const real = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
  let code: string | undefined = 'EACCES'
  vi.mocked(lstat).mockImplementation(async (path, options) => {
    if (path === (code === 'ENOENT' ? broken : child)) throw Object.assign(new Error(code), { code })
    return real.lstat(path, options)
  })
  try {
    const result = await store.inventory(true, true)
    expect(result).toMatchObject({ removed: 1, archiveIncomplete: true })
    expect(result.archiveBytes).toBeGreaterThanOrEqual(5)
    code = 'ENOENT'
    expect(await store.inventory(false, true)).toMatchObject({ archiveBytes: result.archiveBytes, archiveIncomplete: true })
    code = 'EIO'
    await expect(store.inventory(false, true)).rejects.toMatchObject({ code })
    code = undefined
    await expect(store.inventory(false, true)).rejects.toMatchObject({ code })
  } finally {
    vi.mocked(lstat).mockReset()
  }
  expect(await store.inventory(false, true)).toMatchObject({ archiveIncomplete: false })
})
