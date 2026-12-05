// Windows: the platform, its paths, its Typst and its roots. Windows has no
// POSIX shell, and a process that is not elevated may make no links, so where
// macOS and Linux run STAGE_SH, FILL_SH and LEAN_SH in sh, Windows copies the
// same files with $.fs (typst.ts, fonts.ts, composer.tsx). Typst 0.15 reads
// paths in a root as `/a/b` (a virtual path: a drive letter there is an
// error), so a Windows path `C:/a/b` is `/c/a/b` in a root, and the root of a
// compile holds `<run>/c/a/b`. This module is pure: the host calls are in the
// modules that use it.
import type { IuiTheme } from '../../types'

// The OS name the mod keeps (S.hostOs): `Windows` where the engine runs on
// Windows, else what `uname -s` says. The engine's platform names it even
// where `sh` (Git for Windows) is not there to run `uname`.
export function osOf(o: { platform?: string; uname?: string }): string {
  const platform = (o.platform ?? '').trim().toLowerCase()
  if (platform === 'win32' || platform === 'windows' || platform === 'windows_nt') return 'Windows'
  // Git for Windows and MSYS name the kernel: MINGW64_NT-10.0-22631, MSYS_NT-10.0, CYGWIN_NT-10.0.
  if (/^(?:mingw|msys|cygwin|windows)/i.test((o.uname ?? '').trim())) return 'Windows'
  return (o.uname ?? '').trim()
}

export const isWindowsOs = (os: string) => /^windows/i.test(os.trim())

// A Windows path with forward slashes: Windows takes them in every API, and
// Typst's own paths use them. `C:\a\b` and `C:/a/b` are one path.
export const slashesOf = (path: string) => path.replace(/\\/g, '/')

// Whether a path is absolute on Windows: a drive letter (C:/…) or a UNC share
// (//server/share/…, which a Typst root can not name).
export function winAbsOf(path: string): boolean {
  const p = slashesOf(path)
  return /^[A-Za-z]:\//.test(p) || p.startsWith('//')
}

// The drive a Windows path is on, as a root path names it: `C:/a` is `C:/`,
// and `/a` (already a path in a root) is `C:/` too, from its first part.
export const winDriveOf = (path: string) => {
  const m = /^([A-Za-z]):(?=\/|$)/.exec(slashesOf(path))
  return m ? `${m[1]!.toUpperCase()}:/` : null
}

// A path as Typst reads it in a root on Windows: `C:/a/b` is `/c/a/b`, and a
// path already in a root (`/c/a/b`) stays as it is, so a doc read back from
// its JSON stages the same files. `.` and `..` resolve by name. Null for a
// path with no drive (a Typst root can not name it), for a UNC share, and for
// a `..` that would go above the drive.
export function winRootPathOf(path: string): string | null {
  const full = slashesOf(path)
  const drive = /^([A-Za-z]):(?=\/|$)/.exec(full)
  const inRoot = drive ? null : /^\/([A-Za-z])(?=\/|$)/.exec(full)
  if (full.startsWith('//')) return null
  const letter = drive?.[1] ?? inRoot?.[1]
  if (!letter) return null
  const rest = full.slice((drive ?? inRoot)![0].length)
  const parts = [letter.toLowerCase()]
  for (const part of rest.split('/')) {
    if (part === '' || part === '.') continue
    if (part !== '..') parts.push(part)
    else if (parts.length <= 1) return null
    else parts.pop()
  }
  return `/${parts.join('/')}`
}

// The real Windows path of a path in a root: `/c/a/b` is `C:/a/b`. Null when
// it names no drive (a path in the root that Windows can not have).
export function winFromRootOf(path: string): string | null {
  const m = /^\/([A-Za-z])\/(.*)$/.exec(slashesOf(path))
  return m ? `${m[1]!.toUpperCase()}:/${m[2]}` : null
}

// The longest path Windows takes with no `\\?\` prefix. A staged tree adds
// the run folder to each path it copies, so a long plugin path can pass it;
// the cache folder stays short for that reason, and a path over it is logged
// (winStageFits).
export const WIN_MAX_PATH = 260
export const winPathFits = (path: string) => slashesOf(path).length < WIN_MAX_PATH

// The folder a Windows user's cache goes in: %LOCALAPPDATA% (a per-user folder,
// and one Windows' storage cleanup keeps, unlike %TEMP%), then %TEMP%, then
// %USERPROFILE%. Its short name keeps staged paths under WIN_MAX_PATH. The
// first that is an absolute path; '' when none is.
export function winBaseOf(env: { localAppdata?: string; temp?: string; userProfile?: string }): string {
  for (const dir of [env.localAppdata, env.temp, env.userProfile]) {
    const p = slashesOf((dir ?? '').trim()).replace(/\/+$/, '')
    if (p && winAbsOf(p)) return p
  }
  return ''
}

// A Windows user's home: %USERPROFILE% (where HOME and TMPDIR are on macOS
// and Linux). '' when it is not an absolute path.
export function winHomeOf(userProfile?: string): string {
  const p = slashesOf((userProfile ?? '').trim()).replace(/\/+$/, '')
  return p && winAbsOf(p) ? p : ''
}

// The cache and designs folders of a Windows user: two short folders under
// %LOCALAPPDATA%\cc-intelligent-ui (no per-user number: the folder is the
// user's own). With no %LOCALAPPDATA% (or %TEMP%), the cache is null: nothing
// is drawn, as on macOS and Linux with no private cache folder.
export function winCacheOf(base: string): { cache: string; designs: string } | null {
  const b = slashesOf(base).replace(/\/+$/, '')
  return b && winAbsOf(b) ? { cache: `${b}/cc-intelligent-ui/cache`, designs: `${b}/cc-intelligent-ui/designs` } : null
}

// Where Typst is on Windows when the PATH does not find it, in the order the
// mod looks: the folder its own installer uses (site/install.ps1 and
// docs/install.md), winget's links, scoop's shims, cargo's bin, and the two
// folders a release zip is unpacked into. `~` is %USERPROFILE%.
export const WIN_TYPST_FALLBACKS = [
  '~/AppData/Local/cc-intelligent-ui/bin/typst.exe',
  '~/AppData/Local/Microsoft/WinGet/Links/typst.exe',
  '~/scoop/shims/typst.exe',
  '~/.cargo/bin/typst.exe',
  '~/AppData/Local/Programs/typst/typst.exe',
  '~/AppData/Local/typst/typst.exe',
]

// The terminal font the mod names on Windows when it can not read the
// terminal's own settings: Cascadia Mono (Windows Terminal's default), else
// Consolas (every Windows has it). `fonts` are the file names in %WINDIR%\Fonts.
export function winTermFontOf(fonts: readonly string[]): string {
  const has = (name: string) => fonts.some(f => f.toLowerCase() === name.toLowerCase())
  if (has('CascadiaMono.ttf') || has('CascadiaCode.ttf')) return 'Cascadia Mono'
  return has('consola.ttf') ? 'Consolas' : ''
}

// The font face a Windows Terminal settings.json names for the profile in
// use: the default profile's own `font.face` (or the older `fontFace`), else
// its `profiles.defaults`, else '' (Windows Terminal's own default). The file
// is JSON with comments; `jsoncOf` reads it.
export function winTerminalFontOf(settings: unknown, profile?: string): string {
  if (!settings || typeof settings !== 'object') return ''
  const obj = settings as Record<string, unknown>
  const profiles = obj.profiles as Record<string, unknown> | undefined
  const face = (p: unknown): string => {
    if (!p || typeof p !== 'object') return ''
    const one = p as Record<string, unknown>
    const font = one.font as Record<string, unknown> | undefined
    if (font && typeof font.face === 'string') return font.face
    return typeof one.fontFace === 'string' ? one.fontFace : ''
  }
  const list = Array.isArray(profiles?.list) ? (profiles!.list as unknown[]) : []
  const wanted = typeof profile === 'string' && profile ? profile : obj.defaultProfile
  const mine = list.find(p => {
    if (!p || typeof p !== 'object') return false
    const one = p as Record<string, unknown>
    return (typeof wanted === 'string' && one.guid === wanted) || (typeof wanted === 'string' && one.name === wanted)
  })
  return face(mine) || face(profiles?.defaults) || ''
}

// A `where <name>` line as the program the mod runs: an `.exe` first, then a
// `.cmd` or `.bat` (which need cmd.exe: winDetachOf). `where` lists a name's
// shims too (scoop's, winget's), and one name can be several lines.
export function whereOf(stdout: string, names: readonly string[]): Map<string, string> {
  const found = new Map<string, string>(names.map(name => [name, '']))
  const rank = (path: string) => (/\.exe$/i.test(path) ? 0 : /\.(cmd|bat)$/i.test(path) ? 1 : 2)
  for (const line of stdout.split(/\r?\n/)) {
    const path = line.trim()
    if (!path || !winAbsOf(path)) continue
    const base = path.replace(/^.*[\\/]/, '').replace(/\.(exe|cmd|bat|com)$/i, '').toLowerCase()
    for (const name of names) {
      if (base !== name.toLowerCase()) continue
      const was = found.get(name)!
      if (!was || rank(path) < rank(was)) found.set(name, path)
    }
  }
  return found
}

// A Windows command line argument, quoted for `cmd.exe`: one with a space or
// a quote goes in quotes, and a quote in it is doubled (cmd's own rule). Null
// for an argument cmd.exe would expand (%NAME%) or end the line at (a new
// line): a command can not pass it, so the file opens in the system app.
export function winArgOf(arg: string): string | null {
  if (/[%\r\n]/.test(arg)) return null
  return /[\s"]/.test(arg) ? `"${arg.replace(/"/g, '""')}"` : arg
}

// The argv that runs `argv` in the background on Windows: `start` returns at
// once, so a click on a link or a file never waits for the program. Null when
// an argument can not be passed safely (winArgOf).
export function winDetachOf(argv: readonly string[]): string[] | null {
  const args = argv.map(winArgOf)
  if (args.some(a => a === null)) return null
  // The first argument after start is the window title (empty: the program's own).
  return ['cmd.exe', '/d', '/s', '/c', 'start', '""', '/b', ...(args as string[])]
}

// The program that opens a link, or a file in its default app, on Windows:
// FileProtocolHandler takes one argument as it is, with no shell to quote for.
// It uses ShellExecute, so it runs what the file's type runs: only the types
// that run nothing (PLAIN_EXTS, VIEW_EXTS) open with it.
export const WIN_OPENER = ['rundll32.exe', 'url.dll,FileProtocolHandler'] as const

// A stage to make (typst.ts inRoot, composer.tsx makeFilled): the folders,
// and each file as [from, to]: `to` is a path under the run folder, which is
// the root of the compile.
export type Stage = { dirs: string[]; copies: [string, string][] }

// The folders above a path, down to (and not including) the run folder.
function dirsOf(path: string, run: string): string[] {
  const out: string[] = []
  for (let dir = path.replace(/\/[^/]*$/, ''); dir.length > run.length; dir = dir.replace(/\/[^/]*$/, '')) out.push(dir)
  return out
}

// A list of file names, as a theme folder has them, expanded to files: a name
// with a `/` is a folder's file, as `$.fs.list` gives a folder's entries.
export const winFilesUnder = (dir: string, names: readonly string[]) => names.map(name => `${slashesOf(dir).replace(/\/+$/, '')}/${name}`)

// What a Windows run folder holds, as STAGE_SH makes it on macOS and Linux:
// the template's files copied (Typst wants its main file inside the root), the
// built-in themes, the theme in use when it is the user's own, the doc JSON,
// and a copy of each allowed image. `render` are the file names under
// `<root>/render`; `themes` maps a theme folder's name to its file names (with
// a `/` for a folder's file); `themeFiles` are the files of the active theme
// when it is outside `render/` (the user's own), by name in that folder;
// `images` are paths in the root (stageArgs). Null when the plugin path has no
// drive (a UNC share: a Typst root can not name it).
export function winStageOf(o: {
  run: string
  root: string
  docPath: string
  themeDir: string
  render: readonly string[]
  themes: Readonly<Record<string, readonly string[]>>
  themeFiles: readonly string[]
  images: readonly string[]
}): Stage | null {
  const at = winRootPathOf(o.root)
  const docIn = winRootPathOf(o.docPath)
  if (!at || !docIn) return null
  const run = slashesOf(o.run).replace(/\/+$/, '')
  const here = slashesOf(o.root).replace(/\/+$/, '')
  const dirs = new Set<string>([run])
  const copies: [string, string][] = []
  const put = (from: string, inRoot: string) => {
    const to = `${run}${inRoot}`
    for (const dir of dirsOf(to, run)) dirs.add(dir)
    copies.push([slashesOf(from), to])
  }
  for (const name of o.render) put(`${here}/render/${name}`, `${at}/render/${name}`)
  for (const [name, files] of Object.entries(o.themes)) for (const file of files) put(`${here}/render/themes/${name}/${file}`, `${at}/render/themes/${name}/${file}`)
  // A theme of the user's own is outside render/: it comes in with its files.
  const themeHere = slashesOf(o.themeDir).replace(/\/+$/, '')
  const themeIn = themeHere ? winRootPathOf(themeHere) : null
  if (themeHere && themeIn && !themeHere.startsWith(`${here}/render/`)) for (const name of o.themeFiles) put(`${themeHere}/${name}`, `${themeIn}/${name}`)
  for (const dir of dirsOf(`${run}${docIn}`, run)) dirs.add(dir)
  for (const image of o.images) {
    const from = winFromRootOf(image)
    if (from) put(from, image)
  }
  return { dirs: [...dirs], copies }
}

// The paths of a stage that Windows would refuse (over WIN_MAX_PATH): the
// caller logs them, and the compile fails as it does anywhere (the text shows).
export const winStageFits = (stage: Stage) => [...stage.dirs, ...stage.copies.map(c => c[1])].filter(path => !winPathFits(path))

// The files of a folder, from `$.fs.list`: only files, not folders, and not
// what a link points at (a plugin folder has neither on Windows).
export const winFileNames = (entries: readonly { name: string; kind: string }[]) => entries.filter(e => e.kind === 'file').map(e => e.name)

// The `claude-…` folders under the temp folder: Claude Code's own, when its
// name for this user is not known (Windows has no user number).
export const winClaudeTemps = (entries: readonly { name: string; kind: string }[]) =>
  entries.filter(entry => entry.kind === 'dir' && /^claude-/i.test(entry.name)).map(entry => entry.name)

// The `AppsUseLightTheme` value of `reg query … \Themes\Personalize` as the
// OS appearance; null when it is not there (Windows 10 before 1809, or a
// value that is not a number).
export function winModeOf(reg: string): IuiTheme | null {
  const m = /AppsUseLightTheme\s+REG_DWORD\s+0x([0-9a-f]+)/i.exec(reg)
  if (!m) return null
  return Number.parseInt(m[1]!, 16) === 0 ? 'dark' : 'light'
}
