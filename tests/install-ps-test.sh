#!/bin/sh
# Runs the Windows installer (site/install.ps1) with PowerShell against a
# sandbox: a sandbox HOME and %LOCALAPPDATA%, a fake `claude` that fakes the
# plugin lists, and a PATH of its own. The real HOME and the real Claude Code
# are never used. Checks: PowerShell parses the script (the parser is the one
# of the PowerShell that runs it), each Windows release file's SHA-256 is the
# one in the GitHub release, no claude changes nothing, the marketplace and
# the mod are added or updated, a failed update is not called the newest,
# settings.json gets extraKnownMarketplaces.razorback16.autoUpdate = true with
# all other bytes kept, a backup only when it changed, and no change when it is
# set already, turned off by you or not JSON; and the -NoTypst and
# -NoAutoUpdate options.
# Usage: sh tests/install-ps-test.sh   (exit 0 when all pass; skips with no pwsh)
set -u
here=$(cd "$(dirname "$0")/.." && pwd -P)
script=$here/site/install.ps1
runner=$here/tests/install-ps-run.ps1
tmp=$(mktemp -d "${TMPDIR:-/tmp}/iui-install-ps-test.XXXXXX")
tmp=$(cd "$tmp" && pwd -P)
trap 'if [ -n "${KEEP:-}" ]; then echo "kept: $tmp"; else rm -rf "$tmp"; fi' EXIT
pass=0
fail=0
ok() { pass=$((pass + 1)); }
bad() { fail=$((fail + 1)); echo "FAIL: $*"; }

pwsh=
for p in pwsh powershell; do
  if command -v "$p" > /dev/null 2>&1; then pwsh=$(command -v "$p"); break; fi
done
if [ -z "$pwsh" ]; then
  echo "install-ps-test: skipped (no pwsh or powershell)"
  exit 0
fi

# PowerShell resolves the paths: a POSIX path from sh (/d/a/repo) is no
# Windows path, and cygpath's answer is not reliable here, so the runner finds
# site/install.ps1 from its own $PSScriptRoot.

# 1. The script parses.
parse_error=$("$pwsh" -NoLogo -NoProfile -File "$runner" -ParseOnly 2>&1 | grep -v '^parse ok$')
[ -z "$parse_error" ] && ok || bad "site/install.ps1 does not parse: $parse_error"

# 2. The SHA-256 of the two Windows release files is in the script, and is the
#    one of the GitHub release.
for asset in typst-x86_64-pc-windows-msvc.zip typst-aarch64-pc-windows-msvc.zip; do
  grep -q "'$asset' = '[0-9a-f]\{64\}'" "$script" && ok || bad "no SHA-256 for $asset"
done
if command -v curl > /dev/null 2>&1; then
  api=$(curl -fsSL --max-time 20 https://api.github.com/repos/typst/typst/releases/tags/v0.15.1 2> /dev/null || true)
  if [ -n "$api" ]; then
    for asset in typst-x86_64-pc-windows-msvc.zip typst-aarch64-pc-windows-msvc.zip; do
      want=$(printf '%s' "$api" | ASSET=$asset perl -ne 'if (/"name":\s*"\Q$ENV{ASSET}\E"/) { $on = 1 } if ($on && /"digest":\s*"sha256:([0-9a-f]{64})"/) { print $1; exit }' 2> /dev/null || true)
      if [ -z "$want" ]; then continue; fi
      grep -q "'$asset' = '$want'" "$script" && ok || bad "$asset: the digest in install.ps1 is not the release's ($want)"
    done
  fi
fi

# 3. The sandbox: a HOME and a %LOCALAPPDATA%, a fake claude, and the runner.
sandbox() {
  d=$tmp/run-$1
  mkdir -p "$d/home/.claude" "$d/home/AppData/Local" "$d/bin"
  # The fake claude, in the form this host can start: a sh script on macOS and
  # Linux, a .cmd on Windows (PowerShell starts a .cmd, and sh does not run
  # there). Its state is beside it.
  cat > "$d/bin/claude.sh" << 'FAKE'
#!/bin/sh
d=$(dirname "$0")
echo "$*" >> "$d/claude.log"
case "$*" in
  --version*) echo "2.1.320 (Claude Code)" ;;
  "plugin list --json"*) cat "$d/plugins.json" 2> /dev/null || echo '[]' ;;
  "plugin marketplace list --json"*) cat "$d/marketplaces.json" 2> /dev/null || echo '[]' ;;
  "plugin update"*) [ -f "$d/update-fails" ] && exit 1; echo "Updated" ;;
esac
exit 0
FAKE
  chmod +x "$d/bin/claude.sh"
  cat > "$d/bin/claude.cmd" << 'FAKECMD'
@echo off
setlocal
set "d=%~dp0"
if not "%IUI_FAKE%"=="" set "d=%IUI_FAKE%\\"
echo %*>> "%d%claude.log"
echo %* | findstr /C:"--version" >nul && (echo 2.1.320 ^(Claude Code^) & exit /b 0)
echo %* | findstr /C:"plugin marketplace list --json" >nul && (if exist "%d%marketplaces.json" (type "%d%marketplaces.json") else (echo []) & exit /b 0)
echo %* | findstr /C:"plugin list --json" >nul && (if exist "%d%plugins.json" (type "%d%plugins.json") else (echo []) & exit /b 0)
echo %* | findstr /C:"plugin update" >nul && (if exist "%d%update-fails" (exit /b 1) else (echo Updated & exit /b 0))
exit /b 0
FAKECMD
  if command -v cygpath > /dev/null 2>&1; then
    ln -sf claude.cmd "$d/bin/claude" 2> /dev/null || cp "$d/bin/claude.cmd" "$d/bin/claude"
    cp "$d/bin/claude.cmd" "$d/bin/claude.bat" 2> /dev/null || true
  else
    ln -sf claude.sh "$d/bin/claude" 2> /dev/null || cp "$d/bin/claude.sh" "$d/bin/claude"
    chmod +x "$d/bin/claude"
  fi
  printf '%s' "$d"
}

# Runs the installer's functions with the sandbox: $1 the sandbox, then the options.
run_installer() {
  d=$1
  shift
  ( cd "$d" && env -i HOME="$d/home" USERPROFILE="$d/home" LOCALAPPDATA="$d/home/AppData/Local" \
      PATH="$d/bin:/usr/bin:/bin" OS=Windows_NT PROCESSOR_ARCHITECTURE=AMD64 IUI_FAKE="$d" \
      "$pwsh" -NoLogo -NoProfile -File "$runner" "$@" 2>&1 )
}

# A run with no claude: nothing changes, and it says what to do.
d=$(sandbox nocl); rm -f "$d/bin/claude"
out=$(run_installer "$d")
case $out in
  *"Claude Code is not installed"*) ok ;;
  *) bad "no claude: $out" ;;
esac
[ ! -e "$d/home/.claude/settings.json" ] && ok || bad "no claude: settings.json was made"

# A run with a claude and no Typst: the mod is installed, auto-update is set, all other bytes stay.
d=$(sandbox first)
printf '%s\n' '{"permissions":{"allow":["Bash(ls:*)"]},"model":"opus"}' > "$d/home/.claude/settings.json"
out=$(run_installer "$d" -SkipTypst)
case $out in *"installed"*) ok ;; *) bad "first run: the mod is not installed: $out" ;; esac
grep -q 'plugin marketplace add razorback16/cc-intelligent-ui' "$d/bin/claude.log" && ok || bad "first run: no marketplace add"
grep -q 'plugin install cc-intelligent-ui@razorback16 --scope user' "$d/bin/claude.log" && ok || bad "first run: no plugin install"
if printf '%s' "$d/home/.claude/settings.json" | "$pwsh" -NoLogo -NoProfile -Command '
  $Path = [Console]::In.ReadLine()
  $j = Get-Content -LiteralPath $Path -Raw | ConvertFrom-Json
  if ($j.extraKnownMarketplaces.razorback16.autoUpdate -ne $true) { exit 1 }
  if ($j.model -ne "opus") { exit 1 }
  if ($j.permissions.allow[0] -ne "Bash(ls:*)") { exit 1 }
'; then ok; else bad "first run: settings.json is wrong ($(cat "$d/home/.claude/settings.json"))"; fi
[ -f "$d/home/.claude/settings.json.bak-iui" ] && ok || bad "first run: no backup"

# A second run: the marketplace is updated (not added again) and the mod too, and the settings are unchanged.
rm -f "$d/bin/claude.log" "$d/home/.claude/settings.json.bak-iui"
printf '%s' '[{"name":"razorback16","source":"github","repo":"razorback16/cc-intelligent-ui"}]' > "$d/bin/marketplaces.json"
printf '%s' '[{"id":"cc-intelligent-ui@razorback16","scope":"user","version":"0.3.5","enabled":true}]' > "$d/bin/plugins.json"
out=$(run_installer "$d" -SkipTypst)
grep -q 'plugin marketplace update razorback16' "$d/bin/claude.log" && ok || bad "second run: the marketplace was not updated"
grep -q 'plugin install ' "$d/bin/claude.log" && bad "second run: the mod was installed again" || ok
grep -q 'plugin update cc-intelligent-ui@razorback16 --scope user' "$d/bin/claude.log" && ok || bad "second run: the mod was not updated"
[ ! -f "$d/home/.claude/settings.json.bak-iui" ] && ok || bad "second run: a backup was made with no change"

# A failed update: the summary says so.
d=$(sandbox fail)
printf '%s' '[{"name":"razorback16","source":"github"}]' > "$d/bin/marketplaces.json"
printf '%s' '[{"id":"cc-intelligent-ui@razorback16","scope":"user","version":"0.3.5","enabled":true}]' > "$d/bin/plugins.json"
touch "$d/bin/update-fails"
out=$(run_installer "$d" -SkipTypst -SkipAutoUpdate)
case $out in *"NOT updated"*) ok ;; *) bad "failed update: $out" ;; esac

# Auto-update off by the person: kept, with no backup.
d=$(sandbox off)
printf '%s\n' '{"extraKnownMarketplaces":{"razorback16":{"source":{"source":"github","repo":"razorback16/cc-intelligent-ui"},"autoUpdate":false}}}' > "$d/home/.claude/settings.json"
before=$(cat "$d/home/.claude/settings.json")
out=$(run_installer "$d" -SkipTypst)
[ "$(cat "$d/home/.claude/settings.json")" = "$before" ] && ok || bad "auto-update off: the file changed"
[ ! -f "$d/home/.claude/settings.json.bak-iui" ] && ok || bad "auto-update off: a backup was made"

# Not JSON: nothing written, and the run says what to do.
d=$(sandbox broken)
printf '%s' '{ not json' > "$d/home/.claude/settings.json"
out=$(run_installer "$d" -SkipTypst)
[ "$(cat "$d/home/.claude/settings.json")" = '{ not json' ] && ok || bad "not JSON: the file changed"
case $out in *"was not changed"*) ok ;; *) bad "not JSON: $out" ;; esac

# The production entry point (the script's own main), with IUI_NO_TYPST only:
# auto-update must still run. (A real -NoTypst would download the real Typst
# here, a Windows .exe; the environment variable is the same opt-out, and the
# switch binding is covered by the parse and by the -NoAutoUpdate run below.)
d=$(sandbox entry)
out=$( cd "$d" && env -i HOME="$d/home" USERPROFILE="$d/home" LOCALAPPDATA="$d/home/AppData/Local" \
    PATH="$d/bin:/usr/bin:/bin" OS=Windows_NT PROCESSOR_ARCHITECTURE=AMD64 IUI_NO_TYPST=1 IUI_FAKE="$d" \
    "$pwsh" -NoLogo -NoProfile -File "$script" 2>&1 || true )
case $out in
  *"Skipped (-NoTypst"*|*"Skipped (IUI_NO_TYPST"*|*"Typst"*"Skipped"*) ok ;;
  *) bad "the entry point: IUI_NO_TYPST did not skip Typst: $out" ;;
esac
case $out in
  *"Auto-update:  not changed (skipped)"*) bad "the entry point: auto-update was skipped with only IUI_NO_TYPST: $out" ;;
  *) ok ;;
esac
[ -e "$d/home/.claude/settings.json" ] && ok || bad "the entry point: IUI_NO_TYPST alone did not set auto-update ($out)"

# The options: -NoAutoUpdate changes no settings file.
d=$(sandbox opts)
out=$(run_installer "$d" -SkipTypst -SkipAutoUpdate)
[ ! -e "$d/home/.claude/settings.json" ] && ok || bad "-NoAutoUpdate: settings.json was made"
case $out in *"not changed"*|*"not checked"*) ok ;; *) bad "the options: $out" ;; esac

echo "install-ps-test: $pass passed, $fail failed"
[ "$fail" = 0 ]
