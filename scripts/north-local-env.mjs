/** Generate private North deployment templates outside the checkout without overwriting existing settings. */
import { lstatSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'

const repo = realpathSync(resolve(import.meta.dirname, '..'))
const config = join(homedir(), '.config', 'north-private')
const mode = process.argv[2]
if (mode !== 'internal' && mode !== 'development') throw new Error('Expected internal or development')
const directory = join(config, mode)
for (const folder of [join(homedir(), '.config'), config, directory]) {
  const stat = lstatSync(folder, { throwIfNoEntry: false })
  if (stat && !stat.isDirectory()) throw new Error('Expected an ordinary configuration directory')
  if (!stat) mkdirSync(folder, { mode: 0o700 })
  const part = relative(repo, realpathSync(folder))
  if (!isAbsolute(part) && part !== '..' && !part.startsWith('..' + sep)) throw new Error('Refusing to write into the checkout')
}
const lines = ['NORTH_ENVIRONMENT=' + mode, 'NORTH_LAN_ONLY=' + (mode === 'internal' ? '1' : '0')]
if (mode === 'internal') {
  lines.push('# Enter an approved gateway and the identical pin before deployment.',
    'NORTH_LLM_BASE_URL=', 'NORTH_LLM_PINNED_URL=', 'NORTH_LLM_MODEL=', 'NORTH_LLM_DISPLAY_NAME=')
}
writeFileSync(join(directory, 'north.env'), lines.join('\n') + '\n', { flag: 'wx', mode: 0o600 })
