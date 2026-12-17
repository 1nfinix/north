import { describe, expect, it } from 'vitest'
import { allowedNorthAddress, checkNorthAddresses, isNorthPath } from './verify-north-addresses.ts'

describe('North address gate', () => {
  it('distinguishes PowerShell static members from addresses on the same line', () => {
    const path = 'apps/desktop/scripts/north-provision.ps1'
    const members = '[IO.Directory]::CreateDirectory($path) [Security.AccessControl.AceType]::AccessDenied'
    expect(checkNorthAddresses(path, members)).toEqual([])
    expect(checkNorthAddresses(path, members + " 'https://[fd12::2]'")).toHaveLength(1)
    expect(checkNorthAddresses(path, '[name]::dead')).toHaveLength(1)
  })

  it('rejects unrelated public IPv4 addresses and prefixes', () => {
    expect(checkNorthAddresses('NORTH.md', '8.8.8.8\n45.1.2.3\nNORTH_PROXY_NETWORK=45.1.\n管理网（45.1.*）走代理\n')).toHaveLength(4)
  })

  it('does not read a sentence-final version number as a prefix', () => {
    expect(checkNorthAddresses('NORTH.md', 'Generated with python-pptx 1.0.2.\n')).toEqual([])
    expect(checkNorthAddresses('NORTH.md', '私有网段 10.1.*')).toHaveLength(1)
  })

  it('accepts loopback, unspecified and documentation ranges', () => {
    for (const address of ['127.0.0.1', '192.0.2.10', '198.51.100.20', '203.0.113.7', '0.0.0.0', '::1', '2001:db8::1']) {
      expect(checkNorthAddresses('NORTH.md', address), address).toEqual([])
    }
    expect(allowedNorthAddress([172, 32, 0, 1])).toBe(false)
    expect(checkNorthAddresses('NORTH.md', 'NORTH_PROXY_NETWORK=198.51.100.')).toEqual([])
  })

  it('rejects private addresses, deployment files and literal credentials without showing values', () => {
    for (const value of ['10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.2.3',
      'http://[fd00::2]/', 'NORTH_LLM2_NETWORK="192.168."', 'NORTH_LLM3_API_KEY=fixture', 'NORTH_LLM_HEADERS={"X":"fixture"}']) {
      const result = checkNorthAddresses('NORTH.md', value)
      expect(result, value).toHaveLength(1)
      expect(result[0]).not.toContain(value)
    }
    expect(checkNorthAddresses('NORTH.md', 'NORTH_LLM2_BASE_URL=https://fixture@example.com')).toHaveLength(1)
    expect(checkNorthAddresses('NORTH.md', 'NORTH_PROXY=https://gateway.invalid')).toHaveLength(1)
    expect(checkNorthAddresses('NORTH.md', 'NORTH_LLM4_BASE_URL=https://gateway.example.com/v1')).toEqual([])
    expect(checkNorthAddresses('apps/desktop/resources/north.env', '')).toHaveLength(1)
  })

  it('ignores paths outside North ownership', () => {
    expect(isNorthPath('apps/desktop/tests/other.spec.ts')).toBe(false)
    expect(checkNorthAddresses('apps/desktop/tests/other.spec.ts', '8.8.8.8')).toEqual([])
  })
})
