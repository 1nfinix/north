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
const dev = mode === 'development'
const lines = ['NORTH_ENVIRONMENT=' + mode, 'NORTH_LAN_ONLY=1', 'NORTH_DIRECT_NETWORK=']
if (dev) lines.push('NORTH_USER_ID=', 'NORTH_MAC_ID=', 'NORTH_MAC_NETWORK=')
else lines.push('NORTH_PROXY=', 'NORTH_PROXY_NETWORK=')
const limits = dev ? [[300000, 65536], [120000, 65536], [180000, 32768]] : [[1000000, 40960], [180000, 32768]]
for (const [index, [context, output]] of limits.entries()) {
  const prefix = index ? 'NORTH_LLM' + String(index + 1) : 'NORTH_LLM'
  const preferred = index === limits.length - 1
  lines.push('', prefix + '_BASE_URL=', prefix + '_PINNED_URL=', prefix + '_MODEL=' + (preferred ? 'agent-model' : ''),
    prefix + '_DISPLAY_NAME=' + (preferred ? 'Agent-Model' : ''), prefix + '_CONTEXT_WINDOW=' + String(context),
    prefix + '_MAX_TOKENS=' + String(output))
  if (preferred) lines.push(prefix + '_API_KEY=')
  else if (dev) lines.push(prefix + '_HEADERS={"X-User-Id":"${NORTH_USER_ID}","X-Mac-Id":"${NORTH_MAC_ID}"}')
}
lines.push('', 'NORTH_WEB_SEARCH_BASE_URL=', 'NORTH_WEB_FETCH_BASE_URL=', 'NORTH_WEB_ALLOWED_ORIGINS=',
  'NORTH_PLUGIN_MARKET_INDEX_URL=', 'NORTH_PLUGIN_REGISTRY_URL=')
writeFileSync(join(directory, 'north.env'), lines.join('\n') + '\n', { flag: 'wx', mode: 0o600 })
