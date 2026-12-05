# Intelligent UI for Claude Code: the one-line installer for Windows.
#
#   irm https://intelligentui.art/install.ps1 | iex
#
# What it does (docs/install.md has the details):
#   1. Checks Windows, the processor (x86_64 or arm64) and that Claude Code is installed.
#   2. Typst: when no Typst 0.15 or later is found, downloads the official Typst 0.15.1
#      release for windows-msvc (.zip), checks its SHA-256 (in this file) and puts typst.exe
#      in %LOCALAPPDATA%\cc-intelligent-ui\bin.
#   3. Adds the razorback16 marketplace and installs the mod, with the `claude plugin`
#      commands (or updates both when they are there).
#   4. Turns on auto-update for the razorback16 marketplace in the Claude Code
#      settings.json, with a backup of the file before that change.
# Run it again to update. It never needs an administrator, and it runs no downloaded code
# except the Typst program it checked.
# Options: -NoTypst, -NoAutoUpdate (or IUI_NO_TYPST=1, IUI_NO_AUTO_UPDATE=1 in the environment).
#
# Written for Windows PowerShell 5.1 (the one every Windows 10 and 11 has) and PowerShell 7.
# All the work is in functions, and the last line runs them: a cut download runs nothing.

[CmdletBinding()]
param(
  [switch]$NoTypst,
  [switch]$NoAutoUpdate
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2

$Marketplace = 'razorback16'
$MarketplaceRepo = 'razorback16/cc-intelligent-ui'
$PluginName = 'cc-intelligent-ui'
$Plugin = 'cc-intelligent-ui@razorback16'
# The oldest Claude Code that the mod works with (docs/install.md).
$MinClaude = '2.1.298'
$ClaudeSetupUrl = 'https://code.claude.com/docs/en/setup'
$TypstVersion = '0.15.1'
$TypstMin = '0.15'
$TypstUrl = "https://github.com/typst/typst/releases/download/v$TypstVersion"

# SHA-256 of the official Typst 0.15.1 release files for Windows (the `digest` of each
# asset in the GitHub release API). Computed from the files downloaded from
# github.com/typst/typst/releases/tag/v0.15.1.
$TypstSha256 = @{
  'typst-aarch64-pc-windows-msvc.zip' = '4ab28e1b71ec3184d38d580ab797f499b6770d952b6b19167be5cea5c2662e14'
  'typst-x86_64-pc-windows-msvc.zip' = '19ce3551153c2fe7ee9fa2f95208310c8f4d3209fedb699e0333faf8913f6736'
}

# --- Output ----------------------------------------------------------------

function Say([string]$Text) { Write-Host $Text }
function Step([string]$Text) { Write-Host ''; Write-Host $Text -ForegroundColor Cyan }
function Note([string]$Text) { Write-Host "  $Text" }
function Warn([string]$Text) { Write-Host "  Warning: $Text" -ForegroundColor Yellow }
function Fail([string]$Text) {
  Write-Host ''
  Write-Host "Error: $Text" -ForegroundColor Red
  exit 1
}

# A summary line and an undo line for the end.
$SummaryTypst = ''
$SummaryPlugin = ''
$SummaryAuto = ''
$UndoTypst = ''
$Problem = $false

# --- 1. Checks -------------------------------------------------------------

function Test-Platform {
  # Windows PowerShell 5.1 has no $IsWindows (and PS7 makes it read-only): the
  # environment says (OS is Windows_NT on every Windows since NT).
  if ($env:OS -ne 'Windows_NT' -and $env:PROCESSOR_ARCHITECTURE -notin @('AMD64', 'ARM64', 'x86')) {
    Fail 'this installer is for Windows. On macOS and Linux, run: curl -fsSL https://intelligentui.art/install.sh | bash'
  }
  $arch = $env:PROCESSOR_ARCHITECTURE
  if ($env:PROCESSOR_ARCHITEW6432) { $arch = $env:PROCESSOR_ARCHITEW6432 }
  switch ($arch) {
    'AMD64' { $script:Arch = 'x86_64' }
    'ARM64' { $script:Arch = 'aarch64' }
    default { Fail "this processor ($arch) is not supported. Intelligent UI works on x86_64 and arm64 Windows." }
  }
  Note "System: Windows, $script:Arch"
}

function Test-Claude {
  $script:Claude = Get-Command claude -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $script:Claude) {
    Fail "Claude Code is not installed (no claude command on your PATH). Install Claude Code first: $ClaudeSetupUrl`nThen run this installer again. Nothing was changed."
  }
  $script:ClaudePath = $script:Claude.Source
  $version = (& $script:ClaudePath --version 2>$null | Select-Object -First 1) -split '\s+' | Select-Object -First 1
  if ($version -match '^\d+\.\d+\.\d+') {
    Note "Claude Code: $version ($(Format-Path $script:ClaudePath))"
    if (-not (Test-VersionAtLeast $version $MinClaude)) {
      Warn "Intelligent UI needs Claude Code $MinClaude or later. Update Claude Code: claude update"
    }
  } else {
    Warn "could not read the version of Claude Code. Intelligent UI needs $MinClaude or later."
  }
}

# True when version $A >= $B (dotted numbers).
function Test-VersionAtLeast([string]$A, [string]$B) {
  $x = $A.Split('.') | ForEach-Object { [int]($_ -replace '\D.*$', '') }
  $y = $B.Split('.') | ForEach-Object { [int]($_) }
  $n = [Math]::Max($x.Count, $y.Count)
  for ($i = 0; $i -lt $n; $i++) {
    $a = if ($i -lt $x.Count) { $x[$i] } else { 0 }
    $b = if ($i -lt $y.Count) { $y[$i] } else { 0 }
    if ($a -gt $b) { return $true }
    if ($a -lt $b) { return $false }
  }
  return $true
}

# A path as it reads in messages: %USERPROFILE% is ~.
function Format-Path([string]$Path) {
  $userHome = $env:USERPROFILE
  if ($userHome -and $Path.StartsWith($userHome, [StringComparison]::OrdinalIgnoreCase)) { return '~' + $Path.Substring($userHome.Length) }
  return $Path
}

# 0 when a flag is on: -Flag, or IUI_<NAME>=1 in the environment.
function Test-Switch([switch]$Flag, [string]$Variable) {
  # -NoTypst / -NoAutoUpdate only when given. A switch is named here: given
  # positionally, $Flag takes the next word ("IUI_NO_TYPST") as its value.
  if ($Flag.IsPresent) { return $true }
  $value = [string][Environment]::GetEnvironmentVariable($Variable)
  if ($value.Trim() -eq '') { return $false }
  return -not ($value.Trim() -match '^(0|false|no|off)$')
}

# A claude command, shown, then run (no input on its stdin: it can not read this script).
# Its exit code: 0 when it worked (its output goes to the screen unchecked).
function Invoke-Claude {
  param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Arguments)
  Write-Host "  `$ claude $($Arguments -join ' ')"
  $global:LASTEXITCODE = 0
  & $script:ClaudePath @Arguments | Out-Host
  return $LASTEXITCODE
}

# --- 2. Typst --------------------------------------------------------------

# The version of the typst at $Path (0.15.1), or ''.
function Get-TypstVersion([string]$Path) {
  try {
    $line = (& $Path --version 2>$null | Select-Object -First 1)
    if ($line -match '^typst\s+(\d+\.\d+\.\d+)') { return $Matches[1] }
  } catch { }
  return ''
}

# The typst the mod uses (findTypstWin in hooks/lib/win.ts): the PATH, then the
# folders the mod falls back to, in order. '' when there is none.
function Find-ModTypst {
  $cmd = Get-Command typst -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($cmd) { return $cmd.Source }
  $fallbacks = @(
    (Join-Path $env:LOCALAPPDATA 'cc-intelligent-ui\bin\typst.exe'),
    (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links\typst.exe'),
    (Join-Path $env:USERPROFILE 'scoop\shims\typst.exe'),
    (Join-Path $env:USERPROFILE '.cargo\bin\typst.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs\typst\typst.exe'),
    (Join-Path $env:LOCALAPPDATA 'typst\typst.exe')
  )
  foreach ($path in $fallbacks) {
    if ($path -and (Test-Path -LiteralPath $path -PathType Leaf)) { return $path }
  }
  return ''
}

# Downloads $Uri to $OutFile over HTTPS only (PowerShell 5.1 may use TLS 1.0 by default).
function Save-Https([string]$Uri, [string]$OutFile) {
  if ($Uri -notmatch '^https://') { Fail "refusing to download over a non-HTTPS URL: $Uri" }
  try {
    [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.SecurityProtocolType]::Tls12
  } catch { }
  Invoke-WebRequest -Uri $Uri -OutFile $OutFile -UseBasicParsing
}

function Install-Typst {
  Step '2. Typst'
  $dest = Join-Path $env:LOCALAPPDATA 'cc-intelligent-ui\bin\typst.exe'
  $found = Find-ModTypst
  if ($found) {
    $version = Get-TypstVersion $found
    if ($version -and (Test-VersionAtLeast $version $TypstMin)) {
      Note "Typst $version is installed: $(Format-Path $found). Not changed."
      $script:SummaryTypst = "Typst $version, $(Format-Path $found) (already installed)"
      return
    }
    Note "Typst $(if ($version) { $version } else { 'of an unknown version' }) is at $(Format-Path $found). Intelligent UI needs $TypstMin or later."
  }
  if (Test-Path -LiteralPath $dest -PathType Leaf) {
    $version = Get-TypstVersion $dest
    if ($version -and (Test-VersionAtLeast $version $TypstMin)) {
      Note "Typst $version is in $(Format-Path $dest) already. Not changed."
      $script:SummaryTypst = "Typst $version, $(Format-Path $dest) (already installed)"
      return
    }
  }
  $asset = "typst-$script:Arch-pc-windows-msvc.zip"
  $want = $TypstSha256[$asset]
  if (-not $want) { Fail "no Typst release file for $script:Arch-pc-windows-msvc." }
  $work = Join-Path ([System.IO.Path]::GetTempPath()) ("iui-install-" + [System.Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $work -Force | Out-Null
  try {
    $zip = Join-Path $work $asset
    Note "Downloading the official Typst $TypstVersion release: $TypstUrl/$asset"
    try { Save-Https "$TypstUrl/$asset" $zip }
    catch { Fail "the download of Typst failed ($($_.Exception.Message)). Nothing was installed." }
    $got = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($got -ne $want) {
      Fail "the SHA-256 of the downloaded Typst file is not correct (expected $want, got $got). The file was deleted, and nothing was installed."
    }
    Note "SHA-256 is correct: $got"
    $extract = Join-Path $work 'x'
    try { Expand-Archive -LiteralPath $zip -DestinationPath $extract -Force }
    catch { Fail "the archive could not be extracted ($($_.Exception.Message)). Nothing was installed." }
    $bin = Get-ChildItem -LiteralPath $extract -Recurse -Filter 'typst.exe' -File | Select-Object -First 1
    if (-not $bin) { Fail "no typst.exe in $asset. Nothing was installed." }
    $version = Get-TypstVersion $bin.FullName
    if ($version -ne $TypstVersion) { Fail "the downloaded typst does not run here (it gave '$version'). Nothing was installed." }
    $dir = Split-Path -Parent $dest
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    # A copy in the same folder, then one move: never a half-written typst.
    $part = Join-Path $dir ".typst.iui-$PID.exe"
    Copy-Item -LiteralPath $bin.FullName -Destination $part -Force
    Move-Item -LiteralPath $part -Destination $dest -Force
    Note "Installed Typst $TypstVersion`: $(Format-Path $dest)"
    $script:SummaryTypst = "Typst $TypstVersion, $(Format-Path $dest) (downloaded and installed)"
    $script:UndoTypst = "Remove-Item `"$dest`""
  } finally {
    if (Test-Path -LiteralPath $work) { Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue }
  }
  $path = [Environment]::GetEnvironmentVariable('PATH', 'User')
  if ($path -notlike "*$($dir)*") {
    Note "$dir is not on your PATH. Intelligent UI finds Typst there; to run typst in a shell, add that folder to your PATH."
  }
  $pick = Find-ModTypst
  if ($pick -and $pick -ne $dest) {
    Warn "Intelligent UI uses the first Typst it finds: $(Format-Path $pick) (Typst $(Get-TypstVersion $pick)). Remove or update that one, or put $(Format-Path $dir) before it in your PATH."
  }
}

# --- 3. The mod -------------------------------------------------------------

# `claude plugin list --json` as the list it prints; $null when it does not
# print one (an older Claude Code, or an error). The comma keeps one element a
# list (a function's array of one is unrolled to the element).
function Get-PluginList {
  $global:LASTEXITCODE = 0
  $json = & $script:ClaudePath plugin list --json 2>$null | Out-String
  if (-not $json.Trim()) { return $null }
  try { return , @($json | ConvertFrom-Json) } catch { return $null }
}

# The state of the mod in user scope ("1.2.3 enabled"), or ''.
function Get-PluginState {
  $list = Get-PluginList
  if ($null -eq $list) { return '' }
  foreach ($entry in $list) {
    $props = $entry.PSObject.Properties
    $id = if ($null -ne $props['id']) { $props['id'].Value } else { '' }
    $scope = if ($null -ne $props['scope']) { $props['scope'].Value } else { '' }
    if ($id -ne $Plugin -or $scope -ne 'user') { continue }
    $raw = if ($null -ne $props['version']) { $props['version'].Value } else { '' }
    $on = if ($null -ne $props['enabled']) { $props['enabled'].Value } else { $true }
    $version = if ($raw) { $raw } else { '?' }
    $state = if ($on -eq $false) { 'disabled' } else { 'enabled' }
    return "$version $state"
  }
  return ''
}

# The marketplaces Claude Code knows, by name; $null when it does not say.
function Get-Marketplaces {
  $global:LASTEXITCODE = 0
  $json = & $script:ClaudePath plugin marketplace list --json 2>$null | Out-String
  if (-not $json.Trim()) { return $null }
  try { return , @($json | ConvertFrom-Json) } catch { return $null }
}

function Get-VersionOf([string]$State) {
  if (-not $State) { return '?' }
  $v = ($State -split '\s+')[0]
  if ($v) { return $v }
  return '?'
}

function Install-Plugin {
  Step "3. The mod: $Plugin"
  $marketplaces = Get-Marketplaces
  $listed = $false
  foreach ($entry in @($marketplaces)) {
    $name = if ($entry -and $null -ne $entry.PSObject.Properties['name']) { $entry.PSObject.Properties['name'].Value } else { '' }
    if ($name -eq $Marketplace) { $listed = $true }
  }
  if ($listed) {
    if ((Invoke-Claude plugin marketplace update $Marketplace) -ne 0) {
      Warn 'the marketplace update failed. The mod is updated from the copy of the marketplace that Claude Code has, which can be old.'
    }
  } else {
    if ((Invoke-Claude plugin marketplace add $MarketplaceRepo) -ne 0) { Fail "Claude Code could not add the marketplace $MarketplaceRepo." }
  }
  $before = Get-PluginState
  if ($before) {
    if ((Invoke-Claude plugin update $Plugin --scope user) -ne 0) {
      $after = Get-PluginState
      Warn "the update of the mod failed. The installed version ($(Get-VersionOf $after)) stays."
      $script:SummaryPlugin = "$PluginName $(Get-VersionOf $after) (NOT updated: the update failed, refer to the warning above)"
      $script:Problem = $true
      return
    }
    $after = Get-PluginState
    $script:SummaryPlugin = if ((Get-VersionOf $after) -ne (Get-VersionOf $before)) { "$PluginName $(Get-VersionOf $after) (updated from $(Get-VersionOf $before))" } else { "$PluginName $(Get-VersionOf $after) (the newest version was installed already)" }
  } else {
    if ((Invoke-Claude plugin install $Plugin --scope user --yes) -ne 0) { Fail "Claude Code could not install $Plugin." }
    $after = Get-PluginState
    $script:SummaryPlugin = "$PluginName $(Get-VersionOf $after) (installed)"
  }
  if ($after -match 'disabled') { Warn "the mod is disabled in Claude Code. To turn it on: claude plugin enable $Plugin" }
}

# --- 4. Auto-update ---------------------------------------------------------

# The user settings file of Claude Code.
function Get-SettingsFile {
  $dir = if ($env:CLAUDE_CONFIG_DIR) { $env:CLAUDE_CONFIG_DIR } else { Join-Path $env:USERPROFILE '.claude' }
  return (Join-Path $dir 'settings.json')
}

# The place of the brace that closes the top-level JSON object in $Text (the
# index of its '}'); -1 when the braces do not balance (not JSON).
function Get-TopLevelClose([string]$Text) {
  $depth = 0
  $inString = $false
  $escaped = $false
  $last = -1
  for ($i = 0; $i -lt $Text.Length; $i++) {
    $c = $Text[$i]
    if ($inString) {
      if ($escaped) { $escaped = $false }
      elseif ($c -eq '\') { $escaped = $true }
      elseif ($c -eq '"') { $inString = $false }
      continue
    }
    if ($c -eq '"') { $inString = $true; continue }
    if ($c -eq '{') { $depth++; continue }
    if ($c -eq '}') {
      $depth--
      if ($depth -eq 0) { $last = $i }
      if ($depth -lt 0) { return -1 }
    }
  }
  if ($depth -eq 0) { return $last }
  return -1
}

# The JSON with extraKnownMarketplaces.razorback16.autoUpdate = true: the text
# changed, 'unchanged' when it was on, or 'off' when it was turned off (kept).
# A small reader that keeps the file's own bytes and line end, so a change
# inserts text and never rewrites the file (docs/install.md).
function Set-AutoUpdate([string]$File, [string]$Backup) {
  $old = if (Test-Path -LiteralPath $File) { [System.IO.File]::ReadAllText($File) } else { $null }
  $nl = if ($old -and $old.Contains("`r`n")) { "`r`n" } else { "`n" }
  $entry = '{"source":{"source":"github","repo":"' + $MarketplaceRepo + '"},"autoUpdate":true}'
  if (-not $old -or -not $old.Trim()) {
    $text = '{' + $nl + '  "extraKnownMarketplaces": {' + $nl + '    "' + $Marketplace + '": ' + $entry + $nl + '  }' + $nl + '}' + $nl
    $out = 'created'
  } else {
    try { $json = $old | ConvertFrom-Json } catch { return 'invalid: the file is not JSON (nothing was written)' }
    if ($null -eq $json) { return 'invalid: the file is not JSON (nothing was written)' }
    $ekm = $json.PSObject.Properties['extraKnownMarketplaces']
    $marketplaces = if ($null -ne $ekm) { $ekm.Value } else { $null }
    if ($null -eq $marketplaces) {
      # A plain object: add the member inside its top-level braces (the last
      # closing brace that closes the object, found by counting).
      $idx = Get-TopLevelClose $old
      if ($idx -lt 0) { return 'invalid: the file is not a JSON object (nothing was written)' }
      $indent = '  '
      $before = $old.Substring(0, $idx).TrimEnd()
      $sep = if ($before.EndsWith('{')) { '' } else { ',' }
      $text = $before + $sep + $nl + $indent + '"extraKnownMarketplaces": {' + $nl + $indent + $indent + '"' + $Marketplace + '": ' + $entry + $nl + $indent + '}' + $old.Substring($idx)
      $text = $text.TrimEnd() + $nl
      $out = 'changed'
    } else {
      $mineProp = $marketplaces.PSObject.Properties[$Marketplace]
      $mine = if ($null -ne $mineProp) { $mineProp.Value } else { $null }
      if ($null -eq $mine) {
        return 'unchanged: the marketplace entry is declared elsewhere'
      }
      $prop = $mine.PSObject.Properties['autoUpdate']
      $auto = if ($null -ne $prop) { $prop.Value } else { $null }
      if ($auto -eq $true) {
        # Already on: no change.
        return 'unchanged'
      }
      if ($auto -eq $false) {
        # Turned off by the person: kept.
        return 'off'
      }
      # The entry is there without autoUpdate: add it after "autoUpdate": true in it, by text.
      $marker = '"' + $Marketplace + '"'
      $at = $old.IndexOf($marker)
      $open = $old.IndexOf('{', $at)
      if ($at -lt 0 -or $open -lt 0) { return 'invalid: the marketplace entry could not be found (nothing was written)' }
      $text = $old.Substring(0, $open + 1) + $nl + '      "autoUpdate": true,' + $old.Substring($open + 1)
      $out = 'changed'
    }
  }
  if ($out -eq 'unchanged' -or $out -eq 'off' -or $out.StartsWith('invalid')) { return $out }
  $dir = [System.IO.Path]::GetDirectoryName($File)
  if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  # A new file beside it, then one move: a cut write never leaves a half file.
  # (The backup only when the new file is written, as site/install.sh does.)
  if ($old) { [System.IO.File]::WriteAllText($Backup, $old) }
  $part = "$File.iui-$PID"
  [System.IO.File]::WriteAllText($part, $text)
  # Windows PowerShell 5.1 has no three-argument File.Move, and Replace wants
  # a backup file: the old file goes (its copy is the .bak-iui) and the new one
  # is renamed into its place, as site/install.sh's one rename does.
  try {
    if (Test-Path -LiteralPath $File) { Remove-Item -LiteralPath $File -Force }
    [System.IO.File]::Move($part, $File)
  } catch { Remove-Item -LiteralPath $part -ErrorAction SilentlyContinue; throw }
  return $out
}

function Install-AutoUpdate {
  Step "4. Auto-update for the $Marketplace marketplace"
  $file = Get-SettingsFile
  $result = Set-AutoUpdate $file "$file.bak-iui"
  switch -Regex ($result) {
    '^unchanged$' {
      Note "Auto-update is on already ($(Format-Path $file)). Not changed."
      $script:SummaryAuto = 'on (it was on already)'
    }
    '^off$' {
      Note "Auto-update is off: you turned it off (extraKnownMarketplaces.$Marketplace.autoUpdate = false in $(Format-Path $file)). Not changed."
      $script:SummaryAuto = 'off (your choice; not changed)'
    }
    '^created$|^changed$' {
      Note "Set extraKnownMarketplaces.$Marketplace.autoUpdate = true in $(Format-Path $file)."
      if ($result -eq 'changed') { Note "The file before this auto-update change: $(Format-Path $file).bak-iui" }
      $script:SummaryAuto = "on ($(Format-Path $file))"
    }
    default {
      Warn "$(Format-Path $file) was not changed: $result"
      Note 'To turn on auto-update yourself: in Claude Code, type /plugin, go to Marketplaces, select ' + $Marketplace + ', then select Enable auto-update.'
      $script:SummaryAuto = 'NOT turned on (refer to the warning above)'
      $script:Problem = $true
    }
  }
}

# --- 5. Summary -------------------------------------------------------------

function Show-Summary {
  Step 'Done'
  Note "Typst:        $script:SummaryTypst"
  Note "Mod:          $script:SummaryPlugin"
  Note "Auto-update:  $script:SummaryAuto"
  Say ''
  Say 'Restart Claude Code, or type /reload-plugins in a session that runs now.'
  Say 'Intelligent UI works best in fullscreen mode: type /tui fullscreen in Claude Code.'
  Say 'Pictures need a terminal that draws kitty graphics. Stock Windows Terminal has none yet'
  Say '(microsoft/terminal#8389); Orca and other kitty-capable terminals do. Elsewhere you see text.'
  Say 'To see why pictures do or do not show, type /iui details. Docs: https://github.com/razorback16/cc-intelligent-ui'
  Say ''
  Say 'To undo:'
  if ($script:UndoTypst) { Note "Typst:        $script:UndoTypst" }
  Note "Mod:          claude plugin uninstall $Plugin"
  Note "Marketplace:  claude plugin marketplace remove $Marketplace  (also removes its settings entry)"
  Note "Auto-update:  /plugin > Marketplaces > $Marketplace > Disable auto-update"
  if ($script:Problem) {
    Say ''
    Say 'Finished with a problem: refer to the warning above.'
    exit 1
  }
}

# --- Main -------------------------------------------------------------------

Say 'Intelligent UI for Claude Code: installer (Windows)'
Say "It installs Typst $TypstVersion (when no Typst $TypstMin or later is found), the mod $Plugin,"
Say "and turns on auto-update for the $Marketplace marketplace."
Say 'It never needs administrator rights.'
Step '1. Checks'
Test-Platform
Test-Claude
if (Test-Switch -Flag:$NoTypst -Variable 'IUI_NO_TYPST') {
  Step '2. Typst'
  Note 'Skipped (-NoTypst, or IUI_NO_TYPST is set).'
  $script:SummaryTypst = 'not checked (skipped)'
} else {
  Install-Typst
}
Install-Plugin
if (Test-Switch -Flag:$NoAutoUpdate -Variable 'IUI_NO_AUTO_UPDATE') {
  Step '4. Auto-update'
  Note 'Skipped (-NoAutoUpdate, or IUI_NO_AUTO_UPDATE is set).'
  $script:SummaryAuto = 'not changed (skipped)'
} else {
  Install-AutoUpdate
}
Show-Summary
exit 0
