/** North's local scratch inventory. Only the host writes the sibling ownership records. */
import { HarnessError } from '@deepseek-ai/dsh-error'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { lstat, readdir, readFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'

const day = 86_400_000
const recordName = /^([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})\.json$/u
const defaults = { enabled: true, days: 7 }

/** Only malformed regular settings files can be reset from the owner UI. */
export class InvalidScratchSettings extends HarnessError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, 'NORTH_SCRATCH_SETTINGS', options)
  }
}

function validSettings(value: unknown): value is typeof defaults {
  return !!value && typeof value === 'object' && 'enabled' in value && typeof value.enabled === 'boolean'
    && 'days' in value && typeof value.days === 'number' && Number.isInteger(value.days) && value.days >= 1 && value.days <= 90
}

/** Test containment without treating a common filename prefix as a directory.
 * @param root - Absolute directory.
 * @param path - Absolute candidate.
 * @returns Whether the candidate is the directory or its descendant.
 */
export function contains(root: string, path: string): boolean {
  const part = relative(root, path)
  return !isAbsolute(part) && part !== '..' && !part.startsWith('..' + sep)
}

function save(file: string, value: object): void {
  const temporary = file + '.' + randomUUID()
  writeFileSync(temporary, JSON.stringify(value), { flag: 'wx', mode: 0o600 })
  renameSync(temporary, file)
}

async function measure(directory: string, device: bigint) {
  let bytes = 0
  let latest = 0
  let protectedEntry = false
  const digest = createHash('sha256')
  const pending = [directory]
  for (let current = pending.pop(); current !== undefined; current = pending.pop()) {
    const entry = await lstat(current, { bigint: true })
    digest.update(JSON.stringify([current, String(entry.dev), String(entry.ino), String(entry.size),
      String(entry.ctimeNs), String(entry.mtimeNs)]))
    if (entry.dev !== device) {
      protectedEntry = true
      continue
    }
    latest = Math.max(latest, Number(entry.mtimeMs))
    if (entry.isDirectory()) {
      for (const name of (await readdir(current)).sort()) {
        if (name === '.keep' || name === 'KEEP') protectedEntry = true
        pending.push(join(current, name))
      }
    } else if (entry.isFile() && entry.nlink === 1n) bytes += Number(entry.size)
    else protectedEntry = true
  }
  return { bytes, latest, protectedEntry, fingerprint: digest.digest('hex') }
}

/** Manage host-owned scratch. Runner-owned Windows directories stay outside this store. */
export class ScratchStore {
  private readonly settings: string
  private queue: Promise<void> = Promise.resolve()
  /** Absolute managed directory with existing parent aliases resolved. */
  readonly root: string
  constructor(root: string, private readonly canRemove: (directory: string) => boolean) {
    if (!isAbsolute(root)) throw new HarnessError('North scratch requires an absolute directory', 'NORTH_SCRATCH_STORAGE')
    // Pin existing ancestors once. Never follow a link at the managed directory itself.
    let parent = dirname(root)
    while (dirname(parent) !== parent && !existsSync(parent)) parent = dirname(parent)
    this.root = join(realpathSync.native(parent), relative(parent, root))
    this.settings = join(this.root, 'settings.json')
  }

  private checkRoot(): void {
    if (realpathSync.native(this.root) !== this.root || !lstatSync(this.root).isDirectory()) {
      throw new HarnessError('North scratch directory must be a physical directory', 'NORTH_SCRATCH_STORAGE')
    }
  }

  /**
   * Read current preferences, failing closed on invalid persisted settings.
   * @returns The profile settings or defaults for a new profile.
   */
  preferences(): typeof defaults {
    if (!existsSync(this.root)) return defaults
    this.checkRoot()
    if (!existsSync(this.settings)) return defaults
    if (!lstatSync(this.settings).isFile()) throw new HarnessError('Invalid North scratch settings file', 'NORTH_SCRATCH_STORAGE')
    const raw = readFileSync(this.settings, 'utf8')
    let saved: unknown
    try {
      saved = JSON.parse(raw)
    } catch (error) {
      throw new InvalidScratchSettings('Malformed North scratch settings', { cause: error })
    }
    if (!validSettings(saved)) throw new InvalidScratchSettings('Invalid North scratch settings')
    return saved
  }

  /** Restore defaults only if the file is still malformed when the request runs.
   * @returns Completion of the serialized recovery attempt.
   */
  restoreDefaults(): Promise<void> {
    return this.enqueue(() => {
      try {
        this.preferences()
      } catch (error) {
        if (!(error instanceof InvalidScratchSettings)) throw error
        save(this.settings, defaults)
      }
    })
  }

  /** Set the enabled flag and retention period for subsequent calls.
   * @param settings - Validated at the local settings route.
   */
  configure(settings: unknown): Promise<void> {
    return this.enqueue(() => {
      if (!validSettings(settings)) throw new HarnessError('Invalid North scratch settings', 'NORTH_SCRATCH_STORAGE')
      mkdirSync(this.root, { recursive: true, mode: 0o700 })
      this.checkRoot()
      save(this.settings, { enabled: settings.enabled, days: settings.days })
    })
  }

  /** Allocate a new directory and bind its ownership record to its filesystem identity.
   * @returns The scratch path and a callback to record the end of use.
   */
  allocate(): { directory: string; close: () => void } {
    mkdirSync(this.root, { recursive: true, mode: 0o700 })
    this.checkRoot()
    const id = randomUUID()
    const file = join(this.root, id + '.json')
    const directory = join(this.root, id)
    mkdirSync(directory, { mode: 0o700 })
    const { dev, ino } = lstatSync(directory, { bigint: true })
    const owner = { id, dev: String(dev), ino: String(ino), pid: process.pid }
    save(file, owner)
    return { directory, close: () => {
      this.checkRoot()
      save(file, { ...owner, closed: Date.now() })
    } }
  }

  /** List active storage and move closed, idle, verified directories to recovery.
   * @param cleanup - Archive eligible entries instead of just reporting them.
   * @param includeArchives - Measure recovery files for owner requests only.
   * @returns Live usage, recovery totals marked incomplete if a scan failed, and eligible counts.
   */
  inventory(cleanup = false, includeArchives = false): Promise<typeof defaults & {
    directory: string
    available: boolean
    archiveBytes: number
    archiveIncomplete: boolean
    bytes: number
    eligible: number
    removed: number
    protected: number
  }> {
    return this.enqueue(() => this.inspect(cleanup, includeArchives))
  }

  private enqueue<T>(operation: () => T | Promise<T>): Promise<T> {
    const result = this.queue.then(operation)
    this.queue = result.then(() => undefined, () => undefined)
    return result
  }

  private async inspect(cleanup: boolean, includeArchives: boolean) {
    const options = this.preferences()
    const result = {
      ...options, directory: this.root, available: existsSync(this.root),
      bytes: 0, archiveBytes: 0, archiveIncomplete: false, eligible: 0, removed: 0, protected: 0,
    }
    if (!result.available) return result
    const cutoff = Date.now() - options.days * day
    for (const name of await readdir(this.root)) {
      const id = recordName.exec(name)?.[1]
      if (!id) continue
      const record = join(this.root, name)
      const directory = join(this.root, id)
      try {
        if (!(await lstat(record)).isFile()) continue
        const raw = await readFile(record, 'utf8')
        const owner: unknown = JSON.parse(raw)
        const info = await lstat(directory, { bigint: true })
        if (!info.isDirectory() || !owner || typeof owner !== 'object' || !('id' in owner) || owner.id !== id
          || !('dev' in owner) || owner.dev !== String(info.dev) || !('ino' in owner) || owner.ino !== String(info.ino)) continue
        const size = await measure(directory, info.dev)
        if (!this.canRemove(directory) || !('closed' in owner) || typeof owner.closed !== 'number' || owner.closed <= 0 || owner.closed > cutoff
          || size.latest > cutoff || size.protectedEntry) {
          result.protected++
        } else if (cleanup && options.enabled) {
          this.checkRoot()
          const final = await measure(directory, info.dev)
          const current = await lstat(directory, { bigint: true })
          if (final.protectedEntry || final.latest > cutoff || final.fingerprint !== size.fingerprint
            || !current.isDirectory() || current.dev !== info.dev || current.ino !== info.ino
            || current.mtimeNs !== info.mtimeNs || !(await lstat(record)).isFile()
            || await readFile(record, 'utf8') !== raw || !this.canRemove(directory)) {
            result.protected++
          } else {
            // Open handles can still write after validation. Keep the entire tree recoverable.
            this.checkRoot()
            const recovery = mkdtempSync(join(this.root, 'recovery-'))
            renameSync(directory, join(recovery, id))
            renameSync(record, join(recovery, name))
            result.removed++
            continue
          }
        } else result.eligible++
        result.bytes += size.bytes
      } catch (error) {
        if (error instanceof SyntaxError || ['ENOENT', 'EACCES', 'EPERM', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '')) {
          result.protected++
          continue
        }
        throw error
      }
    }
    if (includeArchives) {
      this.checkRoot()
      const device = (await lstat(this.root, { bigint: true })).dev
      for (const name of await readdir(this.root)) {
        if (!/^recovery-[a-zA-Z0-9]{6}$/u.test(name)) continue
        const path = join(this.root, name)
        try {
          if ((await lstat(path)).isDirectory()) result.archiveBytes += (await measure(path, device)).bytes
        } catch (error) {
          if (!['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM', 'EBUSY', 'ELOOP'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
          result.archiveIncomplete = true
        }
      }
    }
    return result
  }
}
