#requires -Version 5.1
#requires -RunAsAdministrator
# First installation only. Publish the directory and file together, never replace an existing deployment.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Source)
$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSEdition -ne 'Desktop') { throw 'Run with Windows PowerShell 5.1.' }
$parent = 'C:\ProgramData'
$target = Join-Path $parent 'North'
if ([IO.File]::GetAttributes($parent) -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected ProgramData link.' }
if (Test-Path -LiteralPath $target) { throw 'North already exists. Inspect and back up the existing deployment.' }
$sourceFile = Get-Item -LiteralPath $Source
if ($sourceFile.Name -ne 'north.env' -or $sourceFile.PSIsContainer -or
    ($sourceFile.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Select a regular north.env file.' }
$bytes = [IO.File]::ReadAllBytes($sourceFile.FullName)
$staging = Join-Path $parent ('North-' + [Guid]::NewGuid().ToString('N'))
$directoryAcl = [Security.AccessControl.DirectorySecurity]::new()
$directoryAcl.SetSecurityDescriptorSddlForm('O:BAG:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;GRGX;;;BU)')
[void][IO.Directory]::CreateDirectory($staging, $directoryAcl)
$file = Join-Path $staging 'north.env'
$fileAcl = [Security.AccessControl.FileSecurity]::new()
$fileAcl.SetSecurityDescriptorSddlForm('O:BAG:BAD:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;GR;;;BU)')
$stream = [IO.FileStream]::new($file, [IO.FileMode]::CreateNew, [Security.AccessControl.FileSystemRights]::Write,
    [IO.FileShare]::None, 4096, [IO.FileOptions]::None, $fileAcl)
try { $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Dispose() }
[IO.Directory]::Move($staging, $target)
