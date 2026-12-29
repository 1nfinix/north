#requires -Version 5.1
# Per-account installation. Never replace settings or import another user's deployment.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Source, [switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
if ([Security.Principal.WindowsPrincipal]::new($identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    $session = [Diagnostics.Process]::GetCurrentProcess().SessionId
    $owners = @(Get-Process -Name explorer -IncludeUserName | Where-Object { $_.SessionId -eq $session } | Select-Object -ExpandProperty UserName -Unique)
    if ($owners.Count -ne 1 -or $owners[0] -ne $identity.Name) { throw 'Run setup as the signed-in desktop user.' }
}
function Test-NorthPrefix([string]$Value) {
    return ($Value -match '^(0|[1-9][0-9]{0,2})\.$' -and [int]$Matches[1] -le 255)
}
function Get-NorthEndpoint([string]$Value) {
    $uri = [Uri]::new($Value, [UriKind]::Absolute)
    if ($uri.Scheme -notin @('http','https') -or !$uri.Host -or $uri.UserInfo -or $uri.Query -or $uri.Fragment) {
        throw 'Invalid service endpoint.'
    }
    return $uri
}
$profileRoot = [Environment]::GetFolderPath('UserProfile')
if (!$profileRoot) { throw 'Missing user profile.' }
$target = Join-Path $profileRoot '.north'
$file = Join-Path $target 'north.env'
if (Test-Path -LiteralPath $target) {
    $folder = Get-Item -Force -LiteralPath $target
    if (!$folder.PSIsContainer -or ($folder.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Invalid user directory.' }
}
if (Test-Path -LiteralPath $file) {
    $existing = Get-Item -Force -LiteralPath $file
    if ($existing.PSIsContainer -or ($existing.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Invalid existing file.' }
    exit 0
}
if (Test-Path -LiteralPath 'C:\ProgramData\North\north.env') { throw 'Migrate the previous deployment before installing.' }
$sourceFile = Get-Item -LiteralPath $Source
if ($sourceFile.Name -ne 'north.env' -or $sourceFile.PSIsContainer -or
    ($sourceFile.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Select a regular north.env file.' }
$bytes = [IO.File]::ReadAllBytes($sourceFile.FullName)
$values = @{}
foreach ($line in ([Text.UTF8Encoding]::new($false, $true).GetString($bytes).TrimStart([char]0xfeff) -split "`r?`n")) {
    if ($line -match '^\s*(#|$)') { continue }
    if ($line -cnotmatch '^\s*(NORTH_[A-Z0-9_]+|DEEPSEEK_API_KEY)\s*=(.*)$' -or $values.ContainsKey($Matches[1])) {
        throw 'Invalid or duplicate setting.'
    }
    $values[$Matches[1]] = $Matches[2].Trim().Trim('"').Trim("'")
}
$origins = @()
$mode = $values.NORTH_ENVIRONMENT
if ($mode -ceq 'external') {
    if ($values.NORTH_LAN_ONLY -ne '0' -or ($values.Keys -match '^NORTH_(LLM|PROXY|DIRECT_NETWORK)')) { throw 'Conflicting external settings.' }
} elseif ($mode -cin @('internal','development')) {
    if ($values.NORTH_LAN_ONLY -ne '1' -or !$values.NORTH_DIRECT_NETWORK -or $values.ContainsKey('DEEPSEEK_API_KEY')) { throw 'Invalid network settings.' }
    $models = @('NORTH_LLM','NORTH_LLM2')
    if ($mode -eq 'development') { $models += 'NORTH_LLM3' }
    elseif (!$values.NORTH_PROXY -or !$values.NORTH_PROXY_NETWORK) { throw 'Missing proxy settings.' }
    if (!(Test-NorthPrefix $values.NORTH_DIRECT_NETWORK)) { throw 'Invalid network.' }
    if ($mode -eq 'development') {
        if ($values.NORTH_PROXY -or $values.NORTH_PROXY_NETWORK -or $values.NORTH_LLM3_HEADERS) { throw 'Unexpected development settings.' }
        if ($values.NORTH_MAC_NETWORK -and !(Test-NorthPrefix $values.NORTH_MAC_NETWORK)) { throw 'Invalid identity network.' }
    } elseif (!(Test-NorthPrefix $values.NORTH_PROXY_NETWORK) -or $values.NORTH_PROXY_NETWORK -eq $values.NORTH_DIRECT_NETWORK -or
        (Get-NorthEndpoint $values.NORTH_PROXY).AbsolutePath -ne '/') { throw 'Invalid proxy.' }
    foreach ($field in $values.Keys) {
        if ($field -match '^NORTH_LLM' -and ($field -split '_',3)[1] -notin @($models | ForEach-Object { $_.Substring(6) })) { throw 'Unexpected model.' }
    }
    foreach ($key in $models) {
        $origins += (Get-NorthEndpoint $values[$key+'_BASE_URL']).GetLeftPart([UriPartial]::Authority)
        foreach ($suffix in @('_CONTEXT_WINDOW','_MAX_TOKENS')) {
            $limit = $values[$key+$suffix]
            if ($limit -notmatch '^[1-9][0-9]*$' -or [long]$limit -gt 9007199254740991) { throw 'Invalid model limits.' }
        }
        if (!$values[$key+'_BASE_URL'] -or $values[$key+'_BASE_URL'] -cne $values[$key+'_PINNED_URL'] -or
            !$values[$key+'_MODEL'] -or !$values[$key+'_DISPLAY_NAME'] -or !$values[$key+'_CONTEXT_WINDOW'] -or
            !$values[$key+'_MAX_TOKENS']) { throw 'Incomplete model settings.' }
    }
    if (!$values[$models[-1]+'_API_KEY']) { throw 'Missing default model key.' }
} else { throw 'Unknown deployment.' }
foreach ($name in @('NORTH_WEB_SEARCH_BASE_URL','NORTH_WEB_FETCH_BASE_URL','NORTH_PLUGIN_MARKET_INDEX_URL','NORTH_PLUGIN_REGISTRY_URL')) {
    if ($values[$name] -and (Get-NorthEndpoint $values[$name]).GetLeftPart([UriPartial]::Authority) -in $origins) { throw 'Conflicting service.' }
}
foreach ($site in ($values.NORTH_WEB_ALLOWED_ORIGINS -split ',')) {
    if ($site) {
        $origin = Get-NorthEndpoint $site.Trim()
        if ($origin.AbsolutePath -ne '/' -or $origin.GetLeftPart([UriPartial]::Authority) -in $origins) { throw 'Invalid allowed origin.' }
    }
}
if ($CheckOnly) { exit 0 }
[void][IO.Directory]::CreateDirectory($target)
if ([IO.File]::GetAttributes($target) -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected directory link.' }
$stage = Join-Path $target ([Guid]::NewGuid().ToString('N') + '.tmp')
try {
    [IO.File]::WriteAllBytes($stage, $bytes)
    [IO.File]::Move($stage, $file)
} finally {
    if ([IO.File]::Exists($stage)) { [IO.File]::Delete($stage) }
}
