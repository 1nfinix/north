/** Compare local North changes and incoming upstream paths without fetching or changing refs. */
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')

function git(...args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
}

function paths(...args: string[]): string[] {
  return git(...args).split('\0').filter(Boolean)
}

/**
 * Group paths by the kind of review they need during an upstream merge.
 * @param path - Repository-relative Git path.
 * @returns A single review category.
 */
export function category(path: string): string {
  if (/(?:^|\/)(?:tests?|snapshots|__tests__|__snapshots__)(?:\/|$)|\.(?:spec|e2e|test)\./u.test(path)) return '测试与快照'
  if (/^(?:pnpm-lock\.yaml|THIRD_PARTY_NOTICES\.md|docs\/(?:config-catalog|event-producer-consumer)(?:\.zh)?\.md)$/u.test(path)
    || /(?:\.i18n\.yaml|\.generated\.ts|\/(?:api|slot)-catalog\.ts)$/u.test(path)) return '生成文件与锁文件'
  if (/^(?:packages\/north\/|NORTH[^/]*\.md|\.north-|scripts\/north-|scripts\/verify-north-|\.github\/workflows\/north-)/u.test(path)
    || /^apps\/desktop\/(?:src|scripts|resources)\/north[-.]/u.test(path)) return 'North 自有'
  if (/^(?:apps|packages)\/.*\/src\//u.test(path)) return '运行时代码'
  if (/^(?:docs|website)\/|\.md$/u.test(path)) return '文档'
  return '其他源码与配置'
}

function report(ref: string, list: boolean): void {
  const upstream = git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}').trim()
  const base = git('merge-base', upstream, 'HEAD').trim()
  const incoming = new Set(paths('diff', '--no-renames', '--name-only', '-z', base, upstream, '--'))
  const tracked = paths('diff', '--no-renames', '--name-only', '-z', base, '--')
  const untracked = paths('ls-files', '--others', '--exclude-standard', '-z')
  const changes = [...new Set([...tracked, ...untracked])].sort()
  const overlap = changes.filter(path => incoming.has(path))
  const groups = Object.groupBy(changes, category)
  console.log(`上游 ${ref} @ ${upstream.slice(0, 12)}，共同基线 ${base.slice(0, 12)}`)
  console.log(`North 差异 ${changes.length}，含未跟踪 ${untracked.length}。上游变化 ${incoming.size}，双方同路径 ${overlap.length}。`)
  for (const [label, files] of Object.entries(groups)) {
    if (!files) continue
    console.log(`${label}  ${files.length}`)
    if (list) for (const file of files) console.log('  ' + JSON.stringify(file))
  }
  for (const file of overlap) console.log('双方改动  ' + JSON.stringify(file))
}

if (import.meta.main) {
  const args = process.argv.slice(2).filter(arg => arg !== '--list')
  if (args.length > 1 || args[0]?.startsWith('-')) throw new Error('Usage: node scripts/north-upstream.ts [ref] [--list]')
  report(args[0] ?? 'upstream/master', process.argv.includes('--list'))
}
