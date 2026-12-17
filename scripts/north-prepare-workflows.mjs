/** Make upstream workflow fixtures available for local and CI tests without registering them on GitHub. */
import { constants, copyFileSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const github = resolve(import.meta.dirname, '../.github')
const fixtures = join(github, 'upstream-workflows')
for (const name of readdirSync(fixtures)) {
  if (!/^[a-z0-9-]+\.yml$/u.test(name) || name.startsWith('north-')) throw new Error('Unexpected workflow fixture: ' + name)
  const source = join(fixtures, name)
  const path = join(github, 'workflows', name)
  if (!lstatSync(source).isFile()) throw new Error('Unsafe workflow fixture: ' + name)
  const existing = lstatSync(path, { throwIfNoEntry: false })
  if (!existing) copyFileSync(source, path, constants.COPYFILE_EXCL)
  else if (!existing.isFile() || !readFileSync(path).equals(readFileSync(source))) throw new Error('Workflow conflict: ' + name)
}
