/** Reject deployment credentials and non-documentation network literals in tracked North-owned files. */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { isIPv6 } from 'node:net'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const deploymentFile = /(?:^|\/)(?:north\.env|\.env)$/u
const root = fileURLToPath(new URL('../', import.meta.url))

/** @param path - Repository-relative path. @returns Whether North owns its contents. */
export function isNorthPath(path: string): boolean {
  return /^NORTH[^/]*\.md$/u.test(path)
    || path.startsWith('packages/north/')
    || path.startsWith('apps/desktop/resources/')
    || /^apps\/desktop\/(?:src|tests)\/north-[^/]*$/u.test(path)
    || /^apps\/desktop\/scripts\/north-[^/]*$/u.test(path)
    || /^\.github\/workflows\/north-[^/]*$/u.test(path)
    || /^apps\/web\/tests\/north-[^/]*$/u.test(path)
    || path.startsWith('apps/web/tests/expected/north-')
}

/** @param octets - IPv4 octets or a trailing-dot prefix. @returns Whether the represented range is allowed. */
export function allowedNorthAddress(octets: number[]): boolean {
  const [a, b, c, d] = octets
  if (a === 127) return true
  if (a === 192 && b === 0 && c === 2) return true
  if (a === 198 && b === 51 && c === 100) return true
  if (a === 203 && b === 0 && c === 113) return true
  return octets.length === 4 && a === 0 && b === 0 && c === 0 && d === 0
}

/** @param path - Repository-relative path. @param content - File text. @returns File and line diagnostics. */
export function checkNorthAddresses(path: string, content: string): string[] {
  if (deploymentFile.test(path)) return [`${path}: deployment file cannot be published`]
  if (!isNorthPath(path) || path.endsWith('.png')) return []
  const diagnostics: string[] = []
  for (const [index, line] of content.split(/\r?\n/u).entries()) {
    const location = `${path}:${index + 1}`
    // The LAN validator declares RFC 1918 network bases, never deployment addresses.
    if (path === 'packages/north/dev-bundle/src/index.ts'
      && /^  networks\.addSubnet\('(?:10\.0\.0\.0', 8|172\.16\.0\.0', 12|192\.168\.0\.0', 16|fc00::', 7, 'ipv6')\)$/u.test(line)) continue
    // PowerShell members such as [IO.FileAttributes]::Directory start with a valid IPv6 prefix.
    const addressText = line.replace(/(\[[a-z_]\w*(?:\.\w+)*\])::[a-f]+(?=[g-z_])/giu, '$1 ')
    for (const match of addressText.matchAll(/(?<![\da-f:])[\da-f:]{2,}(?![\da-f:])/giu)) {
      const value = match[0].toLowerCase()
      if (isIPv6(value) && value !== '::1' && value !== '::' && !value.startsWith('2001:db8:')) {
        diagnostics.push(`${location}: IPv6 address outside allowed ranges`)
      }
    }
    if (/^\s*(?:export\s+)?NORTH_(?:LLM[2-4]?_BASE_URL|PROXY)\s*=/iu.test(line)) {
      const endpoint = URL.parse(line.slice(line.indexOf('=') + 1).trim().replace(/^(['"])(.*)\1$/u, '$2'))
      if (endpoint && (endpoint.username || endpoint.password || endpoint.search || endpoint.hash
        || !/^(?:localhost|[\d.]+|\[.*\]|(?:[\w-]+\.)*example(?:\.(?:com|org|net))?)$/iu.test(endpoint.hostname))) {
        diagnostics.push(`${location}: endpoint must use a documentation host without credentials`)
      }
    }
    const sensitive = /(?:^|\s)(?:NORTH_[A-Z0-9_]*(?:KEY|TOKEN|PASSWORD|SECRET|USER_ID|MAC_ID|HEADERS)|DEEPSEEK_API_KEY)\s*=\s*(.+)$/iu
    const assignment = sensitive.exec(line)?.[1]
    if (assignment) {
      const value = assignment.trim().replace(/^(['"])(.*)\1$/u, '$2')
      if (value && !/^(?:dummy_key|EMPTY|<[^>]+>|\$\{[A-Z0-9_]+\})(?:\s|$)/u.test(value)
        && !/^\{(?:"[\w-]+":"\$\{NORTH_[A-Z0-9_]+\}",?)+\}$/u.test(value)) {
        diagnostics.push(`${location}: deployment value must be a placeholder`)
      }
    }
    const full = /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/gu
    for (const match of line.matchAll(full)) {
      const octets = match[0].split('.').map(Number)
      if (octets.some(part => part > 255)) continue
      if (!allowedNorthAddress(octets)) diagnostics.push(`${path}:${index + 1}: IPv4 address outside allowed ranges`)
    }
    // A prefix is a NORTH_* value ending in a dot or a range written with a wildcard (`10.1.*`);
    // a version number that ends a sentence (`1.0.2.`) is neither.
    const prefix = /(?:^|\s)NORTH_[A-Z0-9_]+\s*=\s*['"]?(\d{1,3}(?:\.\d{1,3}){0,2})\.(?![\d.*xX])/gu
    const wildcard = /(?<![\d.])(\d{1,3}(?:\.\d{1,3}){0,2})\.[*xX](?![\w.])/gu
    for (const match of [...line.matchAll(prefix), ...line.matchAll(wildcard)]) {
      const octets = String(match[1]).split('.').map(Number)
      if (octets.some(part => part > 255)) continue
      if (!allowedNorthAddress(octets)) diagnostics.push(`${path}:${index + 1}: IPv4 prefix outside allowed ranges`)
    }
  }
  return diagnostics
}

/** @returns Diagnostics from tracked North files. */
export function verifyTrackedNorthAddresses(): string[] {
  const paths = execFileSync('git', ['ls-files', '-z'], { cwd: root, maxBuffer: 16 * 1024 * 1024 })
    .toString('utf8').split('\0').filter(path => isNorthPath(path) || deploymentFile.test(path))
  return paths.flatMap(path => checkNorthAddresses(path, deploymentFile.test(path) ? '' : readFileSync(resolve(root, path), 'utf8')))
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const diagnostics = verifyTrackedNorthAddresses()
  if (diagnostics.length > 0) {
    for (const diagnostic of diagnostics) console.error(diagnostic)
    process.exitCode = 1
  }
}
