/** Block local sensitive literals from added Git lines and pushed commit messages without revealing their values. */
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'

async function scanGit(cwd: string, args: string[], consume: (line: string) => void): Promise<void> {
  const child = spawn('git', args, { cwd, stdio: ['ignore', 'pipe', 'inherit'] })
  let pending = ''
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk: string) => {
    const lines = (pending + chunk).split('\n')
    pending = lines.pop() ?? ''
    for (const line of lines) consume(line.endsWith('\r') ? line.slice(0, -1) : line)
  })
  const code = await new Promise<number | null>((resolveCode, reject) => {
    child.once('error', reject)
    child.once('close', resolveCode)
  })
  if (pending) consume(pending)
  if (code !== 0) throw new Error('North sensitive check failed to read Git history')
}

/** @param cwd - Git worktree. @returns Non-comment local literals, or null when unconfigured. */
export function readSensitivePatterns(cwd: string): string[] | null {
  const commonDir = execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd, encoding: 'utf8' }).trim()
  const file = resolve(isAbsolute(commonDir) ? commonDir : resolve(cwd, commonDir), 'info/north-sensitive-patterns')
  if (!existsSync(file)) return null
  return readFileSync(file, 'utf8').split(/\r?\n/u).map(line => line.trim()).filter(line => line !== '' && !line.startsWith('#'))
}

function addedLineScanner(patterns: string[], diagnostics: string[]): (line: string) => void {
  let path = ''
  let lineNumber: number | undefined
  return (line) => {
    if (line.startsWith('diff --git ')) {
      lineNumber = undefined
      path = ''
    } else if (line.startsWith('@@ ')) {
      const match = /\+(\d+)/u.exec(line)
      if (match) lineNumber = Number(match[1])
    } else if (lineNumber === undefined) {
      if (line.startsWith('+++ b/')) path = line.slice(6)
    } else if (line.startsWith('+')) {
      if (patterns.some(pattern => line.slice(1).includes(pattern))) diagnostics.push(`${path}:${lineNumber}: 命中本机敏感词`)
      lineNumber += 1
    } else if (line.startsWith(' ')) lineNumber += 1
  }
}

/** @param diff - Unified zero-context Git diff. @param patterns - Local literals. @returns Safe diagnostics. */
export function checkAddedLines(diff: string, patterns: string[]): string[] {
  const diagnostics: string[] = []
  diff.split(/\r?\n/u).forEach(addedLineScanner(patterns, diagnostics))
  return diagnostics
}

// Only the public origin can establish prior publication. A private mirror may already contain the entire branch.
function newBranchRange(cwd: string, sha: string): string[] {
  const remotes = execFileSync('git', ['remote', '-v'], { cwd, encoding: 'utf8' })
  const publicOrigin = /^origin\s+(?:(?:https|ssh):\/\/(?:git@)?github\.com\/|git@github\.com:)1nfinix\/north(?:\.git)?\s+\(fetch\)$/mu
  return publicOrigin.test(remotes) ? [sha, '--not', '--remotes=origin'] : [sha]
}

/** @param cwd - Git worktree. @param mode - Hook phase. @param pushInput - Git pre-push ref lines. @returns Safe diagnostics. */
export async function checkSensitiveHook(cwd: string, mode: 'staged' | 'pre-push', pushInput = ''): Promise<string[]> {
  const patterns = readSensitivePatterns(cwd)
  if (patterns === null) return ['north-sensitive-hook: 本机敏感词文件不存在，跳过检查']
  const diagnostics: string[] = []
  const options = ['--no-ext-diff', '--no-color', '--no-textconv']
  if (mode === 'staged') {
    await scanGit(cwd, ['diff', '--cached', '--unified=0', ...options], addedLineScanner(patterns, diagnostics))
    return diagnostics
  }
  for (const inputLine of pushInput.split(/\r?\n/u).filter(Boolean)) {
    const [localRef, localSha, , remoteSha] = inputLine.split(/\s+/u)
    if (!localRef || !localSha || /^0+$/u.test(localSha)) continue
    const range = remoteSha && !/^0+$/u.test(remoteSha)
      ? [`${remoteSha}..${localSha}`]
      : newBranchRange(cwd, localSha)
    let sha = ''
    await scanGit(cwd, ['log', '--format=%x00%H%n%B', ...options, ...range], (line) => {
      if (line.startsWith('\0')) sha = line.slice(1, 13)
      else if (sha && patterns.some(pattern => line.includes(pattern))) {
        diagnostics.push(`${sha}: 提交信息命中本机敏感词`)
        sha = ''
      }
    })
    await scanGit(cwd, ['log', '--format=', '--unified=0', '-p', '--diff-merges=first-parent', ...options, ...range], addedLineScanner(patterns, diagnostics))
  }
  return diagnostics
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === import.meta.filename) {
  const mode = process.argv[2]
  if (mode !== 'staged' && mode !== 'pre-push') throw new Error('Expected staged or pre-push')
  const input = mode === 'pre-push' ? readFileSync(0, 'utf8') : ''
  const messages = await checkSensitiveHook(process.cwd(), mode, input)
  for (const message of messages) console.error(message)
  if (messages.some(message => message.includes('命中本机敏感词'))) process.exitCode = 1
}
