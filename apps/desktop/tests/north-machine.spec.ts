/** Deployment trust checks with synthetic metadata, without changing the machine configuration. */
import { dirname, join, resolve } from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'
import { readNorthMachineFile } from '../src/north-machine.ts'
import { applyNorthEnvironment, NorthEnvironmentError } from '../src/north-env.ts'

const mocks = vi.hoisted(() => ({
  stat: vi.fn(), opened: vi.fn(), read: vi.fn(), close: vi.fn(), acl: vi.fn(),
}))
vi.mock('node:fs', async importOriginal => ({
  ...await importOriginal<typeof import('node:fs')>(),
  lstatSync: mocks.stat, openSync: () => 42, fstatSync: mocks.opened, readFileSync: mocks.read, closeSync: mocks.close,
}))
vi.mock('node:child_process', () => ({ execFileSync: mocks.acl }))

const folder = resolve('fixture', 'North')
const file = join(folder, 'north.env')
const parent = dirname(folder)
const approved = 'S-1-5-32-544\nS-1-5-18 2032127\nS-1-5-32-545 131241\n'
const identity = { ino: 2n, dev: 1n, ctimeNs: 9n, nlink: 1n }
const overrides = new Map<string, object | undefined>()
beforeEach(() => {
  vi.clearAllMocks()
  overrides.clear()
  mocks.stat.mockImplementation((path: string) => {
    if (overrides.has(path) && !overrides.get(path)) return undefined
    return {
      ...identity, uid: 0, gid: 0, mode: path === file ? 0o644 : 0o755,
      isSymbolicLink: () => false, isFile: () => path === file, isDirectory: () => path !== file,
      ...overrides.get(path),
    }
  })
  mocks.opened.mockReturnValue(identity)
  mocks.read.mockReturnValue('settings')
  mocks.acl.mockReturnValue('')
})

it('defaults only when the directory or file is absent', () => {
  for (const path of [folder, file]) {
    overrides.clear()
    overrides.set(path, undefined)
    expect(readNorthMachineFile(folder, 'darwin')).toBeUndefined()
  }
  expect(mocks.read).not.toHaveBeenCalled()
})

it.each([file, folder, parent])('rejects untrusted ownership, write access and links at %s', (path) => {
  for (const change of [{ uid: 501 }, { mode: 0o777 }, { mode: 0o775 }, { isSymbolicLink: () => true }]) {
    overrides.set(path, change)
    expect(() => readNorthMachineFile(folder, 'darwin')).toThrow()
  }
  expect(mocks.read).not.toHaveBeenCalled()
})

it('rejects extra macOS ACL grants and honors a root-owned admin directory', () => {
  overrides.set(parent, { gid: 80, mode: 0o775 })
  mocks.acl.mockReturnValue('drwxr-xr-x+ 0 0\n 0: user:501 allow write,delete\n')
  expect(() => readNorthMachineFile(folder, 'darwin')).toThrow()
  mocks.acl.mockReturnValue('drwxr-xr-x 0 0\n')
  expect(readNorthMachineFile(folder, 'darwin')).toBe('settings')
  expect(mocks.close).toHaveBeenCalledWith(42)
})

it('rejects an extra hard link and a file swapped between inspection and opening', () => {
  overrides.set(file, { nlink: 2n })
  expect(() => readNorthMachineFile(folder, 'linux')).toThrow()
  overrides.clear()
  mocks.opened.mockReturnValue({ ...identity, ino: 3n })
  expect(() => readNorthMachineFile(folder, 'linux')).toThrow()
  expect(mocks.read).not.toHaveBeenCalled()
  expect(mocks.close).toHaveBeenCalledWith(42)
})

it('permits creating siblings in ProgramData but rejects replacing the managed directory', () => {
  mocks.acl.mockReturnValue(approved).mockReturnValueOnce(approved + 'S-1-5-11 4\n')
  expect(readNorthMachineFile(folder, 'win32')).toBe('settings')
  mocks.acl.mockReturnValueOnce(approved + 'S-1-5-11 64\n')
  expect(() => readNorthMachineFile(folder, 'win32')).toThrow()
})

it.each([folder, file])('requires a trusted Windows owner and DACL at %s', (path) => {
  for (const acl of ['', 'S-1-5-21-1000\n', approved + 'invalid', ...[2, 4, 16, 64, 256, 65536, 262144, 524288, 0x10000000, 0x40000000]
    .map(mask => approved + 'S-1-5-11 ' + String(mask))]) {
    mocks.acl.mockImplementation((_shell, _args, options: { env: { NORTH_CHECK_PATH: string } }) =>
      options.env.NORTH_CHECK_PATH === path ? acl : approved)
    expect(() => readNorthMachineFile(folder, 'win32')).toThrow()
  }
  expect(mocks.read).not.toHaveBeenCalled()
})

it('stops on a permission failure instead of switching environments', () => {
  mocks.stat.mockImplementationOnce(() => { throw new Error('permission denied') })
  const env = { DSH_HOME: 'personal', NORTH_ENVIRONMENT: 'internal' }
  expect(() => { applyNorthEnvironment(folder, env) }).toThrow(NorthEnvironmentError)
  expect(env.NORTH_ENVIRONMENT).toBe('internal')
  expect(mocks.read).not.toHaveBeenCalled()
})
