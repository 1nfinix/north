import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { resolveNorthEnvSource } from '../scripts/north-env-source.mjs'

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
