/**
 * The complete North distribution as enabled profile bundles, without model calls:
 * the brand title, the preinstalled sidebar's terminal and plugin settings,
 * and the Skills settings section, whose effective
 * skills match the `/` menu of a new chat in the workspace a New Session opens
 * (not the server start directory) and whose folder diagnostics list unusable
 * and overridden entries.
 */
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser } from 'playwright'
import { expect, it, onTestFinished, vi } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { connectFreshWorkspaceZh } from './support.ts'
import { captureStableAria, compareOrRefreshGolden, launchWebScaffold, watchConsole, webSnapshotMode, type WebScaffold } from './scaffold.ts'

const NORTH_BUNDLE = fileURLToPath(new URL('../../../packages/north/bundle', import.meta.url))
const DEV_BUNDLE = fileURLToPath(new URL('../../../packages/north/dev-bundle', import.meta.url))
const GOLDEN = fileURLToPath(new URL('./expected/north-distribution/skills.expected.md', import.meta.url))

async function put(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, content)
}

const skill = (name: string, description: string, extra = ''): string => `---\nname: ${name}\ndescription: ${description}\n${extra}---\n`

it('keeps office shell scratch outside the workspace across calls and rejects temporary deliveries', async () => {
  vi.stubEnv('NORTH_LAN_ONLY', '1')
  vi.stubEnv('NORTH_LLM_BASE_URL', 'http://192.0.2.1:8080/v1')
  vi.stubEnv('NORTH_LLM_PINNED_URL', 'http://192.0.2.1:8080/v1')
  for (const suffix of ['2', '3', '4']) vi.stubEnv(`NORTH_LLM${suffix}_BASE_URL`, undefined)
  vi.stubEnv('NORTH_LLM_HEADERS', '{"X-Test":"fixture-only"}')
  onTestFinished(() => { vi.unstubAllEnvs() })
  const harnessHome = await realpath(await mkdtemp(join(tmpdir(), 'north-scratch-test-')))
  onTestFinished(() => rm(harnessHome, { recursive: true, force: true }))
  const scaffold = await launchWebScaffold({
    harnessHome,
    profile: { packages: [{ dir: NORTH_BUNDLE, enabled: true }, { dir: DEV_BUNDLE, enabled: true }], hmr: false },
    agentPresets: { default: 'office' },
    extraOverlayPath: fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url)),
  })
  onTestFinished(() => scaffold.close())
  const create = (id: string, preset = 'office') => scaffold.ctx.agents.create({
    sessionId: SessionId(id),
    meta: { cwd: scaffold.workspaceCwd },
    setup: agentCtx => scaffold.ctx.agentPresets.mount(agentCtx, preset).then(() => undefined),
  })
  const first = await create('north-scratch-first')
  const second = await create('north-scratch-second', 'standard')
  const shell = process.platform === 'win32' ? 'pwsh' : 'bash'
  let sequence = 0
  async function run(owner: typeof first, name: string, args: object) {
    const batch = await scaffold.ctx.tools.execute({
      agent: owner.agent, signal: AbortSignal.timeout(15000),
      calls: [{
        type: 'tool-call', id: brandString<ToolCallId>(`scratch-${++sequence}`), name,
        arguments: JSON.stringify(name === shell ? { description: 'Check scratch isolation', ...args } : args),
      }],
    })
    return batch.results[0]!.result
  }
  try {
    const before = await readdir(scaffold.workspaceCwd)
    const start = await run(first, shell, { command: shell === 'bash'
      ? 'test -z "$NORTH_LLM_HEADERS" && test -n "$DSH_WORK" && test "$PWD" = "$DSH_WORK" && test "$TMPDIR" = "$DSH_WORK" && printf done > check.tmp'
      : 'if ($env:NORTH_LLM_HEADERS) { throw "inherited headers" }; if (!$env:DSH_WORK) { throw "missing scratch" }; Set-Content -NoNewline check.tmp done' })
    expect(start.isError, JSON.stringify(start)).toBe(false)
    const roots = (owner: typeof first) =>
      scaffold.ctx.sandboxPolicy.resolve({ session: owner.agent.session }).additionalWritableRoots ?? []
    const work = roots(first).at(-1)!
    expect(await readFile(join(work, 'check.tmp'), 'utf8')).toBe('done')
    expect(await readdir(scaffold.workspaceCwd)).toEqual(before)
    const denied = await run(first, 'present', { files: [{ path: join(work, 'check.tmp') }] })
    expect(JSON.stringify(denied)).toContain('最终成果')
    for (const path of ['scratch-preview.tmp', 'analyze.py', 'data.json', 'generate_ppt.py']) {
      const stray = await run(first, 'write', { file_path: path, content: 'draft' })
      expect(JSON.stringify(stray)).toContain('DSH_WORK')
    }
    const patch = await run(first, 'apply_patch', { input: '*** Begin Patch\n*** Add File: nested/draft.tmp\n+draft\n*** End Patch' })
    expect(JSON.stringify(patch)).toContain('DSH_WORK')
    const coding = await run(second, shell, { command: shell === 'bash'
      ? 'test "$PWD" = "$DSH_WORKSPACE" || exit 1'
      : 'if ($PWD.Path -ne $env:DSH_WORKSPACE) { throw "wrong project" }' })
    expect(coding.isError, JSON.stringify(coding)).toBe(false)
    expect(coding.value).toMatchObject({ cwd: scaffold.workspaceCwd })
    expect(roots(second)).not.toContain(work)
    expect(roots(second).length).toBeGreaterThan(0)
    const check = await run(first, 'write', { file_path: join(work, 'review.txt'), content: 'checked' })
    expect(check.isError, JSON.stringify(check)).toBe(false)
    expect(await readFile(join(work, 'review.txt'), 'utf8')).toBe('checked')
    const finish = await run(first, shell, { command: shell === 'bash'
      ? 'cp "$DSH_WORK/check.tmp" "$DSH_WORKSPACE/report.txt"'
      : 'Copy-Item "$env:DSH_WORK/check.tmp" "$env:DSH_WORKSPACE/report.txt"' })
    expect(finish.isError, JSON.stringify(finish)).toBe(false)
    expect(await readFile(join(scaffold.workspaceCwd, 'report.txt'), 'utf8')).toBe('done')
    expect((await readdir(scaffold.workspaceCwd)).filter(file => !before.includes(file))).toEqual(['report.txt'])
    const route = '/north-workspace-files'
    expect(await (await scaffold.hostFetch(route)).json()).toMatchObject({
      enabled: true, days: 7, eligible: 0, archiveBytes: 0, lanOnly: true,
    })
    expect(() => scaffold.ctx.llm.stream({ provider: 'deepseek-official', model: 'fixture', messages: [] })).toThrow('内网')
    expect((await scaffold.hostFetch(route, { method: 'POST' })).status).toBe(403)
    const settings = await scaffold.hostFetch(route, {
      method: 'POST', headers: { 'x-north-workspace': 'settings', 'x-north-enabled': 'false', 'x-north-days': '14' },
    })
    expect(await settings.json()).toMatchObject({ enabled: false, days: 14 })
    const disabled = await run(first, shell, { command: 'echo ready' })
    expect(disabled.value).toMatchObject({ cwd: scaffold.workspaceCwd })
    expect(roots(first)).not.toContain(work)
  } finally {
    await second.dispose()
    await first.dispose()
  }
})

it('mounts North with office defaults and development capabilities', async () => {
  const resources: { scaffold?: WebScaffold; browser?: Browser } = {}
  // Placeholder LAN settings make the model selectable; the scenario sends no model request.
  const hadKey = Object.hasOwn(process.env, 'NORTH_LLM_API_KEY')
  const previousKey = process.env.NORTH_LLM_API_KEY
  const hadBaseURL = Object.hasOwn(process.env, 'NORTH_LLM_BASE_URL')
  const previousBaseURL = process.env.NORTH_LLM_BASE_URL
  process.env.NORTH_LLM_API_KEY = 'north-e2e-placeholder'
  process.env.NORTH_LLM_BASE_URL = 'https://gateway.example/v1'
  onTestFinished(async () => {
    try {
      try { await resources.browser?.close() } finally { await resources.scaffold?.close() }
    } finally {
      if (hadKey) process.env.NORTH_LLM_API_KEY = previousKey
      else Reflect.deleteProperty(process.env, 'NORTH_LLM_API_KEY')
      if (hadBaseURL) process.env.NORTH_LLM_BASE_URL = previousBaseURL
      else Reflect.deleteProperty(process.env, 'NORTH_LLM_BASE_URL')
    }
  })
  const scaffold = await launchWebScaffold({
    profile: { packages: [{ dir: NORTH_BUNDLE, enabled: true }, { dir: DEV_BUNDLE, enabled: true }], hmr: false },
    agentPresets: { default: 'office' },
    extraOverlayPath: fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url)),
  })
  resources.scaffold = scaffold
  expect(scaffold.ctx.agentPresets.defaultId).toBe('office')
  expect((await scaffold.ctx.agentPresets.list()).map(preset => preset.id)).toContain('standard')
  const headers = new Headers()
  scaffold.ctx.waterfall('llm-pi-ai/request-headers', {
    provider: 'north-lan', model: 'example-model-a', baseURL: 'https://example.com/v1',
    sessionId: SessionId('north-web-session'),
  }, headers, () => headers)
  expect(headers.get('X-Session-Id')).toBe('north-web-session')
  expect(headers.get('x-session-affinity')).toBe('north-web-session')
  const browserSession = await scaffold.ctx.agents.create({
    sessionId: SessionId('north-browser-tools'),
    meta: { cwd: scaffold.workspaceCwd },
    setup: agentCtx => scaffold.ctx.agentPresets.mount(agentCtx, 'office').then(() => undefined),
  })
  try {
    expect(scaffold.ctx.tools.getAll(browserSession.agent).some(tool => tool.name.startsWith('mcp__playwright-mcp__'))).toBe(true)
  } finally {
    await browserSession.dispose()
  }
  // The server starts in the scaffold root; the workspace the chat opens below it is a project of its own.
  const launch = scaffold.workspaceCwd
  const project = join(launch, 'workspace')
  await mkdir(join(launch, '.git'), { recursive: true })
  await put(join(launch, '.dsh', 'skills', 'launch-only.md'), skill('launch-only', '服务启动目录中的技能'))
  await mkdir(join(project, '.git'), { recursive: true })
  await put(join(project, '.dsh', 'skills', 'repo-guide.md'), skill('repo-guide', '项目内的写作约定'))
  await put(join(project, '.dsh', 'skills', 'dup.md'), skill('dup', '项目版本胜出'))
  await put(join(launch, '.agents-home', 'skills', 'shared-tool.md'), skill('shared-tool', '共享技能'))
  // The Skills section and the `/` menu read the skill folders per request, so seeding after boot is observed.
  const folder = join(scaffold.harnessHome, 'skills')
  await put(join(folder, 'loan-memo', 'SKILL.md'), skill('loan-memo', '贷款审查备忘录'))
  await put(join(folder, 'audit-hidden.md'), skill('audit-hidden', '仅由助手自动使用', 'user-invocable: false\n'))
  await put(join(folder, '.dotted.md'), skill('dotted', '点文件中的技能'))
  await put(join(folder, 'dup.md'), skill('dup', '被项目版本覆盖'))
  await symlink(join(folder, 'missing-target'), join(folder, 'dangling'))

  const browser = await chromium.launch()
  resources.browser = browser
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, locale: 'zh-CN' })
  const errors = watchConsole(page)
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
  await expect.poll(() => page.title(), { timeout: 30_000 }).toBe('诺思')

  // The right sidebar belongs to a workspace.
  await connectFreshWorkspaceZh(page, scaffold.workspaceCwd, 'workspace')
  await page.getByRole('button', { name: '打开右侧边栏', exact: true }).click()
  for (const name of ['文件', 'Git', '任务管理', '侧边对话']) {
    await page.getByText(name, { exact: true }).first().waitFor()
  }
  await page.getByText('新建终端', { exact: true }).waitFor()

  await page.getByRole('button', { name: '设置', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '设置' })
  await dialog.getByText('技能', { exact: true }).first().click()
  await dialog.getByText('/loan-memo', { exact: true }).waitFor()
  const section = await captureStableAria(page, '[role="dialog"] section[aria-label="技能"]', scaffold.workspaceCwd)
  await compareOrRefreshGolden(GOLDEN, section, webSnapshotMode())
  const commands = (await dialog.getByRole('region', { name: '当前生效的技能' }).getByText(/^\/[a-z0-9-]+$/).allTextContents())
    .map(command => command.slice(1)).sort()
  expect(commands).toEqual(expect.arrayContaining([
    'browser-check', 'chart', 'dotted', 'dup', 'frontend-page', 'loan-memo', 'office', 'ppt-report',
    'repo-guide', 'shared-tool', 'skill-creator', 'weekly-report',
    'code-review', 'git-commit', 'debugging', 'unit-test', 'code-explain', 'sql-review', 'api-doc', 'script-helper',
  ]))
  expect(commands).not.toContain('audit-hidden')
  expect(commands).not.toContain('launch-only')
  const scratch = join(scaffold.harnessHome, 'cache', 'north-work')
  await put(join(scratch, 'settings.json'), '{')
  await put(join(scratch, 'recovery-abc123', 'draft.txt'), 'example')
  await dialog.getByText('临时文件', { exact: true }).first().click()
  const files = dialog.getByRole('region', { name: '临时文件' })
  await files.getByRole('button', { name: '恢复默认设置' }).click({ timeout: 10_000 })
  await files.getByText('已归档占用', { exact: true }).waitFor()
  expect(await files.getByRole('checkbox').isChecked()).toBe(true)
  expect(await files.getByRole('combobox').inputValue()).toBe('7')
  expect(await readFile(join(scratch, 'recovery-abc123', 'draft.txt'), 'utf8')).toBe('example')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })

  // The `/` menu of the blank chat lists exactly the user-invocable skills the section shows.
  await page.locator('[data-composer-input][contenteditable="true"]').first().fill('/')
  const options = page.locator('[role="listbox"] [id^="dsh-slash-option-skill-"]')
  await expect.poll(() => options.count(), { timeout: 15_000 }).toBe(commands.length)
  const offered = await options.allTextContents()
  for (const name of commands) {
    expect(offered.filter(text => text.startsWith(name)).length, name).toBeGreaterThan(0)
  }
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await dialog.getByRole('button', { name: '插件管理', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  await page.locator('[data-plugin-panel]').getByRole('heading', { name: '内置插件配置', exact: true }).waitFor()
  expect(errors.pageErrors).toEqual([])
})
