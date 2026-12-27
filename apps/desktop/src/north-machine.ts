/** Trust checks for the administrator-owned desktop deployment. */
import { HarnessError } from '@deepseek-ai/dsh-error'
import { execFileSync } from 'node:child_process'
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const windowsSecurity = String.raw`
$ErrorActionPreference = 'Stop'
$path = $env:NORTH_CHECK_PATH
$attributes = [IO.File]::GetAttributes($path)
if ($attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'reparse point' }
if ($attributes -band [IO.FileAttributes]::Directory) {
  $acl = [IO.Directory]::GetAccessControl($path)
} else {
  $acl = [IO.File]::GetAccessControl($path)
}
$sd = [Security.AccessControl.RawSecurityDescriptor]::new($acl.GetSecurityDescriptorBinaryForm(), 0)
if ($null -eq $sd.DiscretionaryAcl) { throw 'missing DACL' }
$sd.Owner.Value
foreach ($ace in $sd.DiscretionaryAcl) {
  if ($ace.AceFlags -band [Security.AccessControl.AceFlags]::InheritOnly) { continue }
  if ($ace.AceType -eq [Security.AccessControl.AceType]::AccessDenied) { continue }
  if ($ace.AceType -ne [Security.AccessControl.AceType]::AccessAllowed) { throw 'unsupported ACE' }
  $ace.SecurityIdentifier.Value + ' ' + $ace.AccessMask
}
`
const administrators = new Set([
  'S-1-5-18', 'S-1-5-32-544',
  'S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464', // TrustedInstaller
])

function trustedWindowsPath(path: string, parent: boolean): boolean {
  const system = 'C:\\Windows\\System32'
  const shell = system + '\\WindowsPowerShell\\v1.0\\powershell.exe'
  const output = execFileSync(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', windowsSecurity], {
    encoding: 'utf8', timeout: 5000, windowsHide: true, cwd: system, stdio: ['ignore', 'pipe', 'pipe'],
    env: { SystemRoot: 'C:\\Windows', WINDIR: 'C:\\Windows', PATH: system, NORTH_CHECK_PATH: path },
  })
  const [owner, ...entries] = output.trim().split(/\r?\n/u)
  if (!owner || !administrators.has(owner)) return false
  // ProgramData can allow creating siblings, but never replacing an existing managed directory.
  const write = 0x500d0150 | (parent ? 0 : 0x6)
  return entries.every((entry) => {
    const match = /^(S-[0-9-]+) (-?\d+)$/u.exec(entry)
    return !!match?.[1] && (administrators.has(match[1]) || (Number(match[2]) & write) === 0)
  })
}

function trustedPath(path: string, parent: boolean, platform: NodeJS.Platform): boolean {
  const info = lstatSync(path)
  if (info.isSymbolicLink()) return false
  if (platform === 'win32') return trustedWindowsPath(path, parent)
  const adminGroup = platform === 'darwin' && info.gid === 80
  if (info.uid !== 0 || (info.mode & (adminGroup ? 0o002 : 0o022)) !== 0) return false
  if (platform !== 'darwin') return true
  const listing = execFileSync('/bin/ls', ['-ldne', path], {
    encoding: 'utf8', timeout: 3000, env: { LC_ALL: 'C' }, stdio: ['ignore', 'pipe', 'pipe'],
  })
  return !/^\s*\d+:.*\ballow\b/imu.test(listing)
}

/**
 * Verify the deployment hierarchy before reading. Only absent configuration selects the public defaults.
 * @param directory - Fixed machine directory chosen by Desktop.
 * @param platform - Local operating system.
 * @returns The machine file contents or undefined when absent.
 */
export function readNorthMachineFile(directory: string, platform: NodeJS.Platform = process.platform): string | undefined {
  const file = join(directory, 'north.env')
  const parent = dirname(directory)
  const ancestors = platform === 'darwin' ? [dirname(parent), parent] : [parent]
  for (const path of ancestors) {
    if (!lstatSync(path).isDirectory()) throw new HarnessError('Invalid North deployment parent', 'NORTH_DEPLOYMENT_TRUST')
  }
  const folder = lstatSync(directory, { throwIfNoEntry: false })
  if (!folder) return undefined
  if (!folder.isDirectory() || ancestors.some(path => !trustedPath(path, true, platform))
    || !trustedPath(directory, false, platform)) throw new HarnessError('Untrusted North deployment directory', 'NORTH_DEPLOYMENT_TRUST')
  const info = lstatSync(file, { bigint: true, throwIfNoEntry: false })
  if (!info) return undefined
  if (!info.isFile() || info.nlink !== 1n || !trustedPath(file, false, platform)) throw new HarnessError('Untrusted North deployment file', 'NORTH_DEPLOYMENT_TRUST')
  const fd = openSync(file, constants.O_RDONLY | (platform === 'win32' ? 0 : constants.O_NOFOLLOW))
  try {
    const opened = fstatSync(fd, { bigint: true })
    if (opened.dev !== info.dev || opened.ino !== info.ino || opened.ctimeNs !== info.ctimeNs) {
      throw new HarnessError('North deployment changed while opening', 'NORTH_DEPLOYMENT_TRUST')
    }
    return readFileSync(fd, 'utf8')
  } finally {
    closeSync(fd)
  }
}
