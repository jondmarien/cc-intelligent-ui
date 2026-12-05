param(
  # The installer under test: site/install.ps1, found from this file (a native
  # path, so no shell path conversion is involved).
  [string]$Script = (Join-Path (Split-Path -Parent $PSScriptRoot) 'site\install.ps1'),
  # Only parse it (the syntax check the shell test runs), then stop.
  [switch]$ParseOnly,
  # The switches the test passes (a name PowerShell reads as a common parameter otherwise).
  [switch]$SkipTypst,
  [switch]$SkipAutoUpdate
)
# Runs the installer's own functions (site/install.ps1) against this process's
# sandbox HOME, %LOCALAPPDATA% and PATH: the same code the installer runs, with
# no Windows-only check and no real Typst download (tests/install-ps-test.sh
# sets the sandbox). Used only by that test.
$errors = $null
$tokens = $null
[System.Management.Automation.Language.Parser]::ParseFile($Script, [ref]$tokens, [ref]$errors) | Out-Null
if ($errors.Count -gt 0) {
  foreach ($e in $errors) { Write-Output "$($e.Extent.StartLineNumber): $($e.Message)" }
  exit 1
}
if ($ParseOnly) { Write-Output 'parse ok'; exit 0 }
$text = Get-Content -LiteralPath $Script -Raw
$defs = ($text -split '# --- Main ---')[0]
Invoke-Expression $defs
Test-Platform
Test-Claude
if ($SkipTypst) {
  $SummaryTypst = 'not checked (skipped)'
} else {
  Install-Typst
}
Install-Plugin
if ($SkipAutoUpdate) {
  $SummaryAuto = 'not changed (skipped)'
} else {
  Install-AutoUpdate
}
Show-Summary
