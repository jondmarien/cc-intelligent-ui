param(
  [Parameter(Mandatory = $true)][string]$Script,
  # The switches the test passes (a name PowerShell reads as a common parameter otherwise).
  [switch]$SkipTypst,
  [switch]$SkipAutoUpdate
)
# Runs the installer's own functions (site/install.ps1) against this process's
# sandbox HOME, %LOCALAPPDATA% and PATH: the same code the installer runs, with
# no Windows-only check and no real Typst download (tests/install-ps-test.sh
# sets the sandbox). Used only by that test.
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
