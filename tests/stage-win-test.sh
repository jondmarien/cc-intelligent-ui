#!/bin/sh
# The Windows layout of a compile, with the real Typst (0.15): the tree the
# stage makes (`<run>/c/<plugin>/render`, `<run>/c/<path>/*.png`) compiles with
# the root at the run folder and the template at its path in it, the paths in
# it are `/c/...` (no drive letter: Typst refuses one), the answer's code can
# not read a file outside the run folder, and a drive letter inside Typst is an
# error (so the root is never the plugin's own path).
# The stage itself (winStageOf, stageWin) is checked on any OS by
# tests/windows.test.ts.
#
# Here `C:/x` is a folder named `C:` under a temporary folder (as an MSYS shell
# and Windows see it), which stands for a Windows disk.
# Usage: sh tests/stage-win-test.sh   (exit 0 when all pass; skips with no typst)
set -u
here=$(cd "$(dirname "$0")/.." && pwd -P)
tmp=$(mktemp -d "${TMPDIR:-/tmp}/iui-stage-win-test.XXXXXX")
tmp=$(cd "$tmp" && pwd -P)
trap 'rm -rf "$tmp"' EXIT
pass=0
fail=0
ok() { pass=$((pass + 1)); }
bad() { fail=$((fail + 1)); echo "FAIL: $*"; }

if ! command -v typst > /dev/null 2>&1 || ! command -v python3 > /dev/null 2>&1; then
  echo "stage-win-test: skipped (no typst or python3)"
  exit 0
fi
# A `C:`-shaped tree needs a disk where `C:` is an ordinary folder name; on
# Windows `C:` is the drive itself. There the real windows paths are checked
# by tests/windows.test.ts and by the mod itself.
case $(uname -s 2> /dev/null) in
  MINGW* | MSYS* | CYGWIN* | Windows*)
    echo "stage-win-test: skipped on Windows (a drive-letter folder cannot be made there; tests/windows.test.ts checks the same layout)"
    exit 0
    ;;
esac

# A native path as a path in the root, as winRootPathOf makes it: the
# temporary folder is the disk, so `$tmp/C:/x` is `/c/x` (`C:` becomes `c`,
# with no colon).
in_root() {
  rel=${1#"$tmp/"}
  case $rel in
    [A-Za-z]:*) printf '/%s%s' "$(printf %s "${rel%%:*}" | tr 'A-Z' 'a-z')" "${rel#*:}" ;;
    *) printf '/%s' "$rel" ;;
  esac
}

win=$tmp/C:
plug=$win/plug
run=$win/Users/me/AppData/Local/cc-intelligent-ui/cache/k/r-1
plugIn=$(in_root "$plug")
docIn=$plugIn/doc.json
doc=$run$docIn
picIn=$(in_root "$win/w")
themeIn=$plugIn/render/themes/claude-code
template=$run$plugIn/render/md.typ

mkdir -p "$run$plugIn/render" "$run$picIn" "$(dirname "$doc")" "$win/w"
cp -R "$here/render/." "$run$plugIn/render"
printf '#set page(width: 40pt, height: 20pt, fill: blue)\n' | typst compile -f png - "$win/w/pic.png" 2>/dev/null
cp "$win/w/pic.png" "$run$picIn/pic.png"
printf 'SECRET\n' > "$win/secret.txt"

[ -f "$template" ] && ok || bad "no template in the run folder"
[ -f "$run$themeIn/theme.json" ] && [ -f "$run$themeIn/dark.tmTheme" ] && ok || bad "no theme in the run folder"
[ ! -e "$run$(in_root "$win")/secret.txt" ] && ok || bad "a file beside the answer was staged"

compile() {
  [ -n "${IUI_TRACE:-}" ] && echo "typst --root $run --doc $1" >&2
  typst compile --root "$run" --package-path "$run$plugIn/render/packages" \
    --input theme=dark --input width=220 --input platform=windows --input "theme-dir=$themeIn" --input "doc=$1" \
    "$template" "$2" 2>&1
}

# The answer: a heading, a relative image (from `base`), math, a table, and a
# typst block that reads the theme's JSON through its path in the root.
python3 - "$doc" "$picIn" "$picIn" "$themeIn" <<'IUI_PY'
import json, sys
doc, base, pic, theme = sys.argv[1:5]
md = ('# Title\n\n![p](pic.png) and $e^(i pi)+1=0$.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n'
      f'```typst\n#let t = json("{theme}/theme.json")\n#text(fill: red)[a theme]\n```\n')
json.dump({'base': base, 'segments': [md], 'images': ['pic.png', f'{pic}/pic.png']}, open(doc, 'w'))
IUI_PY

if out=$(compile "$docIn" "$tmp/out.png"); then ok; else bad "the Windows root did not compile: $(printf '%s' "$out" | grep -m 3 -i '^error')"; fi
[ -s "$tmp/out.png" ] && ok || bad "no PNG"

# A path outside the root: not found, and the secret does not leak.
python3 - "$run$plugIn/attack.json" "$(in_root "$win")" <<'IUI_PY'
import json, sys
doc, win = sys.argv[1:3]
md = f'Text.\n\n```typst\n#read("{win}/secret.txt")\n```\n'
json.dump({'base': '/', 'segments': [md], 'images': []}, open(doc, 'w'))
IUI_PY
if out=$(compile "$plugIn/attack.json" "$tmp/attack.png"); then
  bad "a read outside the root compiled"
else
  ok
  case $out in *SECRET*) bad "the secret leaked into the error" ;; *) ok ;; esac
fi

# A drive letter in a Markdown image path: the template reads `C:` as a URL
# scheme and draws the image's alt instead (no file is read: nothing outside
# the root is reachable). That is why rootPathOf turns `C:/w/pic.png` into
# `/c/w/pic.png` before the doc JSON names it in `images`.
python3 - "$run$plugIn/drive.json" <<'IUI_PY'
import json, sys
json.dump({'base': '/', 'segments': ['A picture: ![alt text]("C:/w/pic.png")\n'], 'images': ['C:/w/pic.png']}, open(sys.argv[1], 'w'))
IUI_PY
if out=$(compile "$plugIn/drive.json" "$tmp/drive.png"); then
  ok
  # The alt text is drawn (the image was not read), and nothing leaks.
  case $out in *SECRET*) bad "the secret leaked into the error" ;; *) ok ;; esac
else
  # Typst 0.15 may refuse the drive letter itself ("invalid component"): one
  # of the two is the right outcome, a compile that reads the file is not.
  case $out in
    *'invalid component'*) ok ;;
    *) bad "a drive-letter path: $(printf '%s' "$out" | grep -m 2 -i '^error')" ;;
  esac
fi
echo "stage-win-test: $pass passed, $fail failed"
[ "$fail" = 0 ]
