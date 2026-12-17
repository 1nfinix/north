/** Validate the Git index so local untracked settings never become public build inputs. */
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

const cwd = resolve(import.meta.dirname, '..')
const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
const paths = git('ls-files', '-z').split('\0')
const defaults = 'apps/desktop/resources/north.env.external'
const workflows = new Set(['north-ci.yml', 'north-windows-desktop.yml', 'north-macos-desktop.yml'])
for (const path of paths) {
  if (/[\r\n\u2028\u2029]/u.test(path)) throw new Error('Unexpected line break in a public file name.')
  if (path.startsWith('.github/workflows/') && !workflows.delete(path.slice('.github/workflows/'.length))) {
    throw new Error('Unexpected active workflow. Keep upstream workflows under .github/upstream-workflows.')
  }
  if (/(?:^|\/)\.env(?:[.-].*)?$/iu.test(path) && !path.endsWith('.example')) {
    throw new Error('Local environment file in the Git index.')
  }
  if (path !== defaults && /(?:^|\/)(?:north\.env(?:[.-].*)?|\.env|\.impeccable|north-audit[^/]*|03-output|\.north-releases)(?:\/|$)/iu.test(path)) {
    throw new Error('Private deployment or audit file in the Git index. Unstage it before publication.')
  }
}
if (workflows.size || !git('ls-files', '-s', '--', defaults).startsWith('100644 ')
  || git('show', ':' + defaults).replaceAll('\r\n', '\n') !== 'NORTH_ENVIRONMENT=external\nNORTH_LAN_ONLY=0\n') {
  throw new Error('Expected three North workflows and the two external defaults.')
}
