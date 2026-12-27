import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { checkNorthAppId, northAppId, resolveNorthEnvSource } from '../scripts/north-env-source.mjs'

it('packages only the external defaults and rejects obsolete Dev builds', () => {
  const file = resolveNorthEnvSource({})
  expect(readFileSync(file, 'utf8').replaceAll('\r\n', '\n')).toBe('NORTH_ENVIRONMENT=external\nNORTH_LAN_ONLY=0\n')
  expect(() => resolveNorthEnvSource({ NORTH_DEV_BUILD: '1' })).toThrow('NORTH_DEV_BUILD')
})

it('rejects missing, private, development and credential-bearing sources even when the example was enabled', () => {
  const directory = mkdtempSync(join(tmpdir(), 'north-env-source-'))
  onTestFinished(() => { rmSync(directory, { recursive: true, force: true }) })
  const file = join(directory, 'north.env')
  const select = () => resolveNorthEnvSource({ NORTH_ENV_PATH: file, NORTH_ENV_ALLOW_EXAMPLE: '1' })
  expect(select).toThrow('NORTH_ENV_PATH')
  for (const mode of ['internal', 'development', 'test', 'external\nNORTH_LLM_BASE_URL=other']) {
    writeFileSync(file, `NORTH_ENVIRONMENT=${mode}\nNORTH_LAN_ONLY=0\n`)
    expect(select).toThrow('NORTH_ENV_PATH')
  }
  writeFileSync(file, 'NORTH_ENVIRONMENT=external\r\nNORTH_LAN_ONLY=0\r\n')
  expect(select()).toBe(resolveNorthEnvSource({}))
})

it('uses one North identity for local packages and Windows qualification', () => {
  expect(northAppId).toBe('io.github.1nfinix.north')
  const presets = ['linux', 'windows', 'macos'].flatMap(platform =>
    ['test', 'production'].map(name => `../config/${platform}-packaging/${name}.env.example`))
  const workflow = '../../../.github/workflows/north-windows-desktop.yml'
  for (const file of ['../.env.windows.example', '../.env.macos.example', ...presets, workflow]) {
    const id = /DSH_DESKTOP_APP_ID=([a-z0-9.-]+)/u.exec(readFileSync(new URL(file, import.meta.url), 'utf8'))?.[1]
    checkNorthAppId({ DSH_DESKTOP_APP_ID: id })
  }
  for (const id of [undefined, 'com.deepseek.harness', 'com.example.dev']) {
    expect(() => { checkNorthAppId({ DSH_DESKTOP_APP_ID: id }) }).toThrow('DSH_DESKTOP_APP_ID')
  }
})
