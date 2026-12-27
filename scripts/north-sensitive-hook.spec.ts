import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { checkAddedLines, checkSensitiveHook } from './north-sensitive-hook.ts'

const directories: string[] = []
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

function repository(): string {
  const directory = mkdtempSync(join(tmpdir(), 'north-hook-'))
  directories.push(directory)
  execFileSync('git', ['init', '-q', directory])
  return directory
}

function git(directory: string, ...args: string[]): void {
  execFileSync('git', args, { cwd: directory })
}

describe('North local sensitive hook', () => {
  it('checks added lines resembling file headers and preserves subsequent line numbers', () => {
    const diff = [
      'diff --git a/check.txt b/check.txt', '--- a/check.txt', '+++ b/check.txt',
      '@@ -0,0 +1,3 @@', '+++counter', '+++ b/marker', '+marker',
      'diff --git a/marker b/marker', '--- a/marker', '+++ b/marker', '@@ -1 +1 @@', '-marker', '+safe',
    ].join('\n')
    expect(checkAddedLines(diff, ['marker'])).toEqual(['check.txt:2: 命中本机敏感词', 'check.txt:3: 命中本机敏感词'])
  })

  it('checks content introduced only by a merge commit', async () => {
    const directory = repository()
    writeFileSync(join(directory, '.git/info/north-sensitive-patterns'), 'zz-fake-secret-zz\n')
    git(directory, 'config', 'user.name', 'North Hook Test')
    git(directory, 'config', 'user.email', 'north-hook@example.invalid')
    git(directory, 'commit', '-qm', 'base', '--allow-empty')
    git(directory, 'branch', 'side')
    git(directory, 'commit', '-qm', 'main change', '--allow-empty')
    const base = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: directory, encoding: 'utf8' }).trim()
    git(directory, 'checkout', '-q', 'side')
    git(directory, 'commit', '-qm', 'side change', '--allow-empty')
    git(directory, 'checkout', '-q', '--detach', base)
    git(directory, 'merge', '--no-commit', '--no-ff', 'side')
    writeFileSync(join(directory, 'check.txt'), 'zz-fake-secret-zz\n')
    git(directory, 'add', 'check.txt')
    git(directory, 'commit', '-qm', 'merge')
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: directory, encoding: 'utf8' }).trim()
    expect(await checkSensitiveHook(directory, 'pre-push', `refs/heads/main ${head} refs/heads/main ${base}\n`))
      .toEqual(['check.txt:1: 命中本机敏感词'])
  })

  it('rejects a staged added literal without printing it', async () => {
    const directory = repository()
    const commonDir = execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: directory, encoding: 'utf8' }).trim()
    mkdirSync(join(directory, commonDir, 'info'), { recursive: true })
    writeFileSync(join(directory, commonDir, 'info/north-sensitive-patterns'), '# ignored-comment\nzz-fake-secret-zz\n')
    writeFileSync(join(directory, 'check.txt'), 'zz-fake-secret-zz\n')
    git(directory, 'add', 'check.txt')
    const diagnostics = await checkSensitiveHook(directory, 'staged')
    expect(diagnostics).toEqual(['check.txt:1: 命中本机敏感词'])
    expect(diagnostics.join(' ')).not.toContain('zz-fake-secret-zz')
    const run = spawnSync(join(process.cwd(), 'node_modules/.bin/tsx'), [join(import.meta.dirname, 'north-sensitive-hook.ts'), 'staged'], { cwd: directory, encoding: 'utf8' })
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('check.txt:1')
    expect(run.stderr).not.toContain('zz-fake-secret-zz')
  })

  it('checks added lines in the pushed commit range', async () => {
    const directory = repository()
    const commonDir = execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: directory, encoding: 'utf8' }).trim()
    writeFileSync(join(directory, commonDir, 'info/north-sensitive-patterns'), 'zz-fake-secret-zz\n')
    git(directory, 'config', 'user.name', 'North Hook Test')
    git(directory, 'config', 'user.email', 'north-hook@example.invalid')
    writeFileSync(join(directory, 'check.txt'), 'baseline\n')
    git(directory, 'add', 'check.txt')
    git(directory, 'commit', '-qm', 'baseline')
    const base = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: directory, encoding: 'utf8' }).trim()
    writeFileSync(join(directory, 'check.txt'), 'baseline\nzz-fake-secret-zz\n')
    git(directory, 'add', 'check.txt')
    git(directory, 'commit', '-qm', 'addition')
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: directory, encoding: 'utf8' }).trim()
    const diagnostics = await checkSensitiveHook(directory, 'pre-push', `refs/heads/main ${head} refs/heads/main ${base}\n`)
    expect(diagnostics).toEqual(['check.txt:2: 命中本机敏感词'])
    expect(diagnostics.join(' ')).not.toContain('zz-fake-secret-zz')
  })

  it('excludes only commits already tracked by the public origin', async () => {
    const directory = repository()
    const commonDir = execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: directory, encoding: 'utf8' }).trim()
    writeFileSync(join(directory, commonDir, 'info/north-sensitive-patterns'), 'zz-fake-secret-zz\n')
    git(directory, 'config', 'user.name', 'North Hook Test')
    git(directory, 'config', 'user.email', 'north-hook@example.invalid')
    writeFileSync(join(directory, 'check.txt'), 'zz-fake-secret-zz\n')
    git(directory, 'add', 'check.txt')
    git(directory, 'commit', '-qm', 'zz-fake-secret-zz')
    const published = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: directory, encoding: 'utf8' }).trim()
    git(directory, 'remote', 'add', 'origin', 'https://github.com/1nfinix/north.git')
    git(directory, 'update-ref', 'refs/remotes/private/main', published)
    writeFileSync(join(directory, 'check.txt'), 'safe replacement\n')
    git(directory, 'add', 'check.txt')
    git(directory, 'commit', '-qm', 'safe follow-up')
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: directory, encoding: 'utf8' }).trim()
    const input = `refs/heads/new ${head} refs/heads/new ${'0'.repeat(40)}\n`
    const hits = [expect.stringContaining('提交信息命中'), 'check.txt:1: 命中本机敏感词']
    expect(await checkSensitiveHook(directory, 'pre-push', input)).toEqual(hits)
    git(directory, 'update-ref', 'refs/remotes/origin/main', published)
    expect(await checkSensitiveHook(directory, 'pre-push', input)).toEqual([])
    git(directory, 'remote', 'set-url', 'origin', 'https://example.invalid/private.git')
    expect(await checkSensitiveHook(directory, 'pre-push', input)).toEqual(hits)
  })

  it('blocks a sensitive commit message without revealing its literal', async () => {
    const directory = repository()
    const commonDir = execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: directory, encoding: 'utf8' }).trim()
    writeFileSync(join(directory, commonDir, 'info/north-sensitive-patterns'), 'zz-fake-secret-zz\n')
    git(directory, 'config', 'user.name', 'North Hook Test')
    git(directory, 'config', 'user.email', 'north-hook@example.invalid')
    writeFileSync(join(directory, 'check.txt'), 'safe content\n')
    git(directory, 'add', 'check.txt')
    git(directory, 'commit', '-qm', 'safe subject', '-m', 'zz-fake-secret-zz')
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: directory, encoding: 'utf8' }).trim()
    const input = `refs/heads/new ${head} refs/heads/new ${'0'.repeat(40)}\n`
    const diagnostics = await checkSensitiveHook(directory, 'pre-push', input)
    expect(diagnostics).toEqual([`${head.slice(0, 12)}: 提交信息命中本机敏感词`])
    const run = spawnSync(join(process.cwd(), 'node_modules/.bin/tsx'), [join(import.meta.dirname, 'north-sensitive-hook.ts'), 'pre-push'], { cwd: directory, input, encoding: 'utf8' })
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('提交信息命中本机敏感词')
    expect(run.stderr).not.toContain('zz-fake-secret-zz')
  })

  it('rejects an unreadable commit range instead of accepting an empty diff', async () => {
    const directory = repository()
    writeFileSync(join(directory, '.git/info/north-sensitive-patterns'), 'marker')
    await expect(checkSensitiveHook(directory, 'pre-push', 'HEAD missing refs/heads/main absent'))
      .rejects.toThrow('failed to read Git history')
  })

  it('scans the entire added line after a bare carriage return before commit and push', async () => {
    const directory = repository()
    writeFileSync(join(directory, '.git/info/north-sensitive-patterns'), 'marker')
    writeFileSync(join(directory, 'sample'), 'safe\rmarker\n')
    git(directory, 'add', 'sample')
    const expected = ['sample:1: 命中本机敏感词']
    expect(await checkSensitiveHook(directory, 'staged')).toEqual(expected)
    git(directory, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'first')
    expect(await checkSensitiveHook(directory, 'pre-push', 'HEAD HEAD refs/heads/new 0000')).toEqual(expected)
  })

  it('passes when the local list is missing', async () => {
    expect(await checkSensitiveHook(repository(), 'staged')).toEqual(['north-sensitive-hook: 本机敏感词文件不存在，跳过检查'])
  })

  it('ignores comment lines', async () => {
    const directory = repository()
    const commonDir = execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: directory, encoding: 'utf8' }).trim()
    writeFileSync(join(directory, commonDir, 'info/north-sensitive-patterns'), '# ignored-comment\n')
    writeFileSync(join(directory, 'check.txt'), 'ignored-comment\n')
    git(directory, 'add', 'check.txt')
    expect(await checkSensitiveHook(directory, 'staged')).toEqual([])
  })
})
