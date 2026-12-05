import { expect, test } from 'claude-code/testing'


import {
  base64BytesOf, convertCall, fillCall, imageFullsOf, measureCall, noNetworkEnv, parseOd, pngSize, probeCall, pngSizesOf, rootPathOf, stageArgs, templateIn, typstCall, typstInputs,
} from '../hooks/lib/typst'
import {
  isWindowsOs, osOf, slashesOf, winAbsOf, winBaseOf, winCacheOf, winClaudeTemps, winDriveOf, winFileNames, winFromRootOf, winHomeOf, winModeOf, winOpenArgv, winProgramOf,
  winDocIn, winPathFits, winRootPathOf, winStageFits, winStageOf, winTermFontOf, winTerminalFontOf, winThemeIn, whereOf, WIN_MAX_PATH, WIN_OPENER, WIN_TYPST_FALLBACKS,
} from '../hooks/lib/win'
import { clipImagePaths, claudeTmpOf, claudeTmpWin } from '../hooks/lib/images'
import { openArgv, detachedArgv, detachedWin } from '../hooks/lib/open'
import { fileOf } from '../hooks/lib/links'
import { imagePathOf, isDrivePath, localImages } from '../hooks/lib/markdown'
import { S, type Env } from '../hooks/lib/state'
import { DEFAULT_METRICS } from '../hooks/lib/state'
import { hintText } from '../hooks/lib/clipboard'
import { shellRcOf, SETUP_WINDOWS } from '../hooks/lib/setup'
import { DEFAULT_CELL, noTypstOf, typstHintOf } from '../hooks/lib/settings'

// Windows on another OS: every function here is pure, so the paths, the
// stage and the commands are the ones a Windows install gets.

const env = (over: Partial<Env> = {}): Env => ({
  typst: 'C:/Users/me/AppData/Local/cc-intelligent-ui/bin/typst.exe', canDraw: true, inline: false, cache: 'C:/Users/me/AppData/Local/cc-intelligent-ui/cache',
  cwd: 'C:/w', root: 'C:/Users/me/.claude/plugins/cc-intelligent-ui', isMac: false, win: true, stamp: '1', home: 'C:/Users/me',
  claudeTmp: 'C:/Users/me/AppData/Local/Temp/claude', termFont: 'Cascadia Mono', designs: 'C:/Users/me/AppData/Local/cc-intelligent-ui/designs',
  metrics: DEFAULT_METRICS, ...over,
})

// ---- The platform ---------------------------------------------------------

test('the OS comes from the engine platform where there is no uname, and from uname where there is', () => {
  expect(osOf({ platform: 'win32' })).toBe('Windows')
  expect(osOf({ platform: 'win32', uname: 'MINGW64_NT-10.0-22631' })).toBe('Windows')
  expect(osOf({ platform: 'linux', uname: 'Linux' })).toBe('Linux')
  expect(osOf({ platform: 'darwin', uname: 'Darwin' })).toBe('Darwin')
  // Git for Windows' sh names the kernel: MINGW64_NT, MSYS_NT or CYGWIN_NT.
  expect(osOf({ uname: 'MINGW64_NT-10.0-22631' })).toBe('Windows')
  expect(osOf({ uname: 'MSYS_NT-10.0' })).toBe('Windows')
  expect(osOf({ uname: 'CYGWIN_NT-10.0' })).toBe('Windows')
  expect(osOf({ uname: 'FreeBSD' })).toBe('FreeBSD')
  expect(osOf({})).toBe('')
  expect(isWindowsOs('Windows')).toBe(true)
  expect(isWindowsOs('windows')).toBe(true)
  expect(isWindowsOs('Darwin')).toBe(false)
})

// ---- Paths ---------------------------------------------------------------

test('a Windows path reads backslashes as slashes, and an absolute path needs a drive or a UNC share', () => {
  expect(slashesOf('C:\\a\\b\\c.png')).toBe('C:/a/b/c.png')
  expect(slashesOf('C:/a/b')).toBe('C:/a/b')
  expect(winAbsOf('C:/a/b')).toBe(true)
  expect(winAbsOf('c:\\a')).toBe(true)
  expect(winAbsOf('//server/share/a.png')).toBe(true)
  expect(winAbsOf('a/b')).toBe(false)
  // A path in a root (`/c/a`) is not a Windows path: no drive names it.
  expect(winAbsOf('/c/a')).toBe(false)
  expect(winDriveOf('C:\\a\\b')).toBe('C:/')
  expect(winDriveOf('d:/x')).toBe('D:/')
  expect(winDriveOf('C:')).toBe('C:/')
  expect(winDriveOf('/c/a')).toBe(null)
  expect(winDriveOf('//server/share')).toBe(null)
})

test('a path in a Typst root on Windows: C:/a/b is /c/a/b, and the drive letter is lower case', () => {
  expect(winRootPathOf('C:/a/b.png')).toBe('/c/a/b.png')
  expect(winRootPathOf('C:\\Users\\me\\shot.png')).toBe('/c/Users/me/shot.png')
  expect(winRootPathOf('d:/x/../y.png')).toBe('/d/y.png')
  expect(winRootPathOf('C:/a/./b//c.png')).toBe('/c/a/b/c.png')
  expect(winRootPathOf('C:/')).toBe('/c')
  expect(winRootPathOf('C:/a/b/')).toBe('/c/a/b')
  // A path already in a root is one too (a doc JSON is read back and staged again).
  expect(winRootPathOf('/c/a/b.png')).toBe('/c/a/b.png')
  expect(winRootPathOf('/c')).toBe('/c')
  // No drive, a UNC share, or a `..` above the drive: no path in a root.
  expect(winRootPathOf('/etc/hosts')).toBe(null)
  expect(winRootPathOf('a/b.png')).toBe(null)
  expect(winRootPathOf('//server/share/a.png')).toBe(null)
  expect(winRootPathOf('C:/..')).toBe(null)
  expect(winRootPathOf('/c/../x')).toBe(null)
  // The template's main file, and the arguments of a stage: Windows paths that sh never sees.
  expect(templateIn('C:/cache/k/r-1', 'C:/plug', true)).toBe('C:/cache/k/r-1/c/plug/render/md.typ')
  expect(templateIn('/tmp/k/r-1', '/plug', false)).toBe('/tmp/k/r-1/plug/render/md.typ')
  expect(rootPathOf('C:/a/../b', true)).toBe('/c/b')
  expect(rootPathOf('/a/./b//c/../d.png')).toBe('/a/b/d.png')
})

test('a path back from a root names its drive, and only a drive', () => {
  expect(winFromRootOf('/c/a/b.png')).toBe('C:/a/b.png')
  expect(winFromRootOf('/c/Users/me/.claude/plugins/x/render/md.typ')).toBe('C:/Users/me/.claude/plugins/x/render/md.typ')
  expect(winFromRootOf('/c')).toBe(null)
  expect(winFromRootOf('/x/y')).toBe('X:/y')
  expect(winFromRootOf('/a/b')).toBe('A:/b')
})

test('the stage of a compile mirrors STAGE_SH: the template, the themes, the doc and each allowed image', () => {
  const stage = winStageOf({
    run: 'C:/Users/me/AppData/Local/cc-intelligent-ui/cache/k/r-1',
    root: 'C:/Users/me/.claude/plugins/cc-intelligent-ui',
    themeDir: 'C:/Users/me/.claude/plugins/cc-intelligent-ui/render/themes/claude-code',
    render: ['md.typ', 'theme.typ', 'fonts.typ', 'measure.typ', 'convert.typ', 'fill.typ', 'packages'],
    themes: { 'claude-code': ['theme.json', 'dark.tmTheme', 'light.tmTheme'], vscode: ['theme.json', 'dark.tmTheme', 'light.tmTheme'] },
    themeFiles: ['theme.json', 'dark.tmTheme', 'light.tmTheme'],
    images: ['/c/w/pic.png', '/c/Users/me/shot.png'],
  })!
  // The root is the run folder; `<run>/c/…` is `C:/…` in it.
  expect(stage.copies).toContainEqual([
    'C:/Users/me/.claude/plugins/cc-intelligent-ui/render/md.typ',
    'C:/Users/me/AppData/Local/cc-intelligent-ui/cache/k/r-1/c/Users/me/.claude/plugins/cc-intelligent-ui/render/md.typ',
  ])
  expect(stage.copies).toContainEqual([
    'C:/Users/me/.claude/plugins/cc-intelligent-ui/render/themes/claude-code/dark.tmTheme',
    'C:/Users/me/AppData/Local/cc-intelligent-ui/cache/k/r-1/c/Users/me/.claude/plugins/cc-intelligent-ui/render/themes/claude-code/dark.tmTheme',
  ])
  expect(stage.copies).toContainEqual([
    'C:/w/pic.png',
    'C:/Users/me/AppData/Local/cc-intelligent-ui/cache/k/r-1/c/w/pic.png',
  ])
  expect(stage.copies).toContainEqual([
    'C:/Users/me/shot.png',
    'C:/Users/me/AppData/Local/cc-intelligent-ui/cache/k/r-1/c/Users/me/shot.png',
  ])
  // No theme link of its own for a built-in theme (it is under render/themes).
  expect(stage.copies.filter(c => c[1].includes('/themes/claude-code/theme.json')).length).toBe(1)
  // Each folder a copy needs is in the stage, and every path fits MAX_PATH.
  for (const [, to] of stage.copies) expect(stage.dirs).toContain(to.replace(/\/[^/]*$/, ''))
  expect(winStageFits(stage)).toEqual([])
})

test('a theme of the user\'s own comes into the root with its files; one under render/ does not', () => {
  const user = winStageOf({
    run: 'C:/cache/k/r-1', root: 'C:/plug', themeDir: 'C:/Users/me/.claude/cc-intelligent-ui/themes/mine',
    render: ['md.typ'], themes: { vscode: ['theme.json'] }, themeFiles: ['theme.json', 'syntax.tmTheme'], images: [],
  })!
  expect(user.copies).toContainEqual(['C:/Users/me/.claude/cc-intelligent-ui/themes/mine/theme.json', 'C:/cache/k/r-1/c/Users/me/.claude/cc-intelligent-ui/themes/mine/theme.json'])
  expect(user.copies).toContainEqual(['C:/Users/me/.claude/cc-intelligent-ui/themes/mine/syntax.tmTheme', 'C:/cache/k/r-1/c/Users/me/.claude/cc-intelligent-ui/themes/mine/syntax.tmTheme'])
  const builtIn = winStageOf({
    run: 'C:/cache/k/r-1', root: 'C:/plug', themeDir: 'C:/plug/render/themes/mine',
    render: ['md.typ'], themes: { mine: ['theme.json'] }, themeFiles: ['theme.json'], images: [],
  })!
  expect(builtIn.copies.filter(c => c[1].includes('render/themes/mine/theme.json')).length).toBe(1)
})

test('a stage that Windows would refuse is named (MAX_PATH), and a plugin with no drive has no stage', () => {
  const long = `C:/${'x'.repeat(WIN_MAX_PATH)}`
  const stage = winStageOf({
    run: `${long}/k/r-1`, root: 'C:/plug', themeDir: 'C:/plug/render/themes/vscode',
    render: ['md.typ'], themes: { vscode: ['theme.json'] }, themeFiles: [], images: [],
  })!
  expect(winStageFits(stage).length).toBeGreaterThan(0)
  expect(winPathFits(`${long}/k`)).toBe(false)
  expect(winPathFits('C:/a/b.png')).toBe(true)
  // A UNC plugin path: no root can name it, so no stage.
  expect(winStageOf({ run: 'C:/r', root: '//server/share/plug', themeDir: 'C:/t', render: [], themes: {}, themeFiles: [], images: [] })).toBe(null)
})

test('the image allow-list of a doc is read as paths in the root, Windows or POSIX', () => {
  const posix = ['pic.png', '/w/pic.png', 'b.png', '/w/b.png']
  expect(imageFullsOf(posix)).toEqual(['/w/pic.png', '/w/b.png'])
  // A Windows doc's paths: the drive becomes a root segment.
  const win = ['pic.png', 'C:/w/pic.png', 'b.png', '/c/w/b.png']
  expect(imageFullsOf(win, true)).toEqual(['/c/w/pic.png', '/c/w/b.png'])
  expect(stageArgs('C:/r', 'C:/plug', 'C:/r/doc.json', 'C:/t', ['a.png', 'C:/w/a.png'], [], true)).toEqual([
    'C:/r', '/c/plug', '/c/r/doc.json', '/c/t', '/c/w/a.png',
  ])
})

// ---- The cache -----------------------------------------------------------

test('the Windows cache is under %LOCALAPPDATA% (then %TEMP%, then %USERPROFILE%), in short folders', () => {
  expect(winBaseOf({ localAppdata: 'C:\\Users\\me\\AppData\\Local' })).toBe('C:/Users/me/AppData/Local')
  expect(winBaseOf({ temp: 'C:\\Temp' })).toBe('C:/Temp')
  expect(winBaseOf({ userProfile: 'C:\\Users\\me' })).toBe('C:/Users/me')
  expect(winBaseOf({ localAppdata: 'relative\\x', temp: 'C:\\Temp' })).toBe('C:/Temp')
  expect(winBaseOf({})).toBe('')
  expect(winCacheOf('C:/Users/me/AppData/Local')).toEqual({
    cache: 'C:/Users/me/AppData/Local/cc-intelligent-ui/cache',
    designs: 'C:/Users/me/AppData/Local/cc-intelligent-ui/designs',
  })
  expect(winCacheOf('')).toBe(null)
  expect(winCacheOf('relative')).toBe(null)
  expect(winHomeOf('C:\\Users\\me')).toBe('C:/Users/me')
  expect(winHomeOf('')).toBe('')
})

test('Claude Code\'s temp folder on Windows: the temp folder, and the claude- folders under it', () => {
  expect(claudeTmpWin({ temp: 'C:\\Users\\me\\AppData\\Local\\Temp' })).toBe('C:/Users/me/AppData/Local/Temp/claude')
  expect(claudeTmpWin({ tmpdir: 'D:\\t' })).toBe('D:/t/claude')
  expect(claudeTmpWin({})).toBe('')
  expect(winClaudeTemps([{ name: 'claude-123', kind: 'dir' }, { name: 'a.png', kind: 'file' }, { name: 'claude', kind: 'dir' }])).toEqual(['claude-123'])
  // macOS and Linux keep their own name.
  expect(claudeTmpOf({ uid: '501', isMac: true })).toBe('/private/tmp/claude-501')
  expect(claudeTmpOf({ uid: '1000', isMac: false })).toBe('/tmp/claude-1000')
})

// ---- Typst -----------------------------------------------------------------

test('the typst commands take Windows paths: the run in a root, the package path, and the drive as a root where the file is read', () => {
  const call = typstCall({
    typst: 'C:/typst/typst.exe', root: 'C:/plug', run: 'C:/cache/k/r-1', cache: 'C:/cache', ppi: 96, inputs: { theme: 'dark' }, out: 'C:/cache/k/a-{0p}.png', win: true,
  })
  expect(call.argv).toContain('C:/cache/k/r-1/c/plug/render/md.typ')
  expect(call.argv).toContain('--root')
  expect(call.argv[call.argv.indexOf('--root') + 1]).toBe('C:/cache/k/r-1')
  expect(call.argv).toContain('--package-path')
  expect(call.argv[call.argv.indexOf('--package-path') + 1]).toBe('C:/plug/render/packages')
  // The same call on macOS and Linux is unchanged.
  const posix = typstCall({ typst: '/usr/bin/typst', root: '/plug', run: '/tmp/k/r-1', cache: '/tmp', ppi: 96, inputs: {}, out: '/tmp/k/a-{0p}.png' })
  expect(posix.argv).toContain('/tmp/k/r-1/plug/render/md.typ')
  expect(convertCall({ typst: 'C:/typst.exe', root: 'C:/plug', cache: 'C:/c', file: 'C:/w/a.pdf', box: { width: 10, height: 10 }, out: 'C:/o.png', win: true }).argv).toContain('C:/')
  expect(convertCall({ typst: '/usr/bin/typst', root: '/plug', cache: '/c', file: '/w/a.pdf', box: { width: 10, height: 10 }, out: '/o.png' }).argv).toContain('/')
  expect(fillCall({ typst: 'C:/typst.exe', run: 'C:/cache/f/r-1', cache: 'C:/c', box: { width: 10, height: 10 }, out: 'C:/o.png' }).argv[3]).toBe('C:/cache/f/r-1')
  const probe = probeCall({ typst: 'C:/typst.exe', root: 'C:/plug', run: 'C:/cache/k/r-1', cache: 'C:/c', inputs: {}, win: true })
  expect(probe.argv).toContain('C:/cache/k/r-1/c/plug/render/md.typ')
  // The font measure reads the plugin from the drive it is on, and names the platform.
  const measure = measureCall('C:/typst.exe', 'C:/plug', 'Consolas', 'C:/plug/render/themes/vscode', true)
  expect(measure[measure.indexOf('--root') + 1]).toBe('C:/')
  expect(measure).toContain('platform=windows')
  expect(measureCall('/usr/bin/typst', '/plug', 'Menlo', '/plug/render/themes/vscode')).not.toContain('platform=windows')
})

test('TYPST_FONT_PATHS takes ; on Windows and : elsewhere, and the Windows call says platform=windows', () => {
  const before = S.userFontPaths
  try {
    S.userFontPaths = 'C:/fonts/a;C:/fonts/b'
    expect(noNetworkEnv('C:/c', true).TYPST_FONT_PATHS).toBe('C:/fonts/a;C:/fonts/b')
    S.userFontPaths = '/fonts/a:/fonts/b'
    expect(noNetworkEnv('/c').TYPST_FONT_PATHS).toBe('/fonts/a:/fonts/b')
    S.userFontPaths = ''
    expect(noNetworkEnv('C:/c', true)).not.toHaveProperty('TYPST_FONT_PATHS')
    S.userFontPaths = ';;'
    expect(noNetworkEnv('C:/c', true).TYPST_FONT_PATHS).toBe('C:/c/no-fonts')
  } finally {
    S.userFontPaths = before
  }
  const argv = typstCall({ typst: 'C:/typst.exe', root: 'C:/plug', run: 'C:/cache/k/r-1', cache: 'C:/c', ppi: 96, inputs: {}, out: 'C:/o.png', win: true }).argv
  expect(argv).toContain('C:/cache/k/r-1/c/plug/render/md.typ')
})

test('a PNG\'s size is read in the hook where there is no od (Windows): the first 24 bytes of the base64', async () => {
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 6, 0x40, 0, 0, 0, 0x40]
  const b64 = btoa(String.fromCharCode(...png))
  expect(parseOd('89 50 4e 47 0d 0a 1a 0a 00 00 00 0d 49 48 44 52 00 00 06 40 00 00 00 40\n@\n').map(pngSize)).toEqual([{ width: 1600, height: 64 }])
  expect(base64BytesOf(b64).slice(0, 24)).toEqual(png)
  expect(base64BytesOf(b64).join(',')).toBe(png.join(','))
  // A read that fails gives no size, as a file that is not a PNG.
  const $ = {
    fs: {
      read: async (path: string) => {
        if (path.endsWith('a.png')) return { base64: b64 }
        throw new Error('ENOENT')
      },
    },
  } as any
  expect(await pngSizesOf($, ['C:/c/a.png', 'C:/c/missing.png'])).toEqual([{ width: 1600, height: 64 }, null])
})

// ---- Finding typst -------------------------------------------------------

test('where typst lists its paths, an .exe before a .cmd or .bat shim, and each name once', () => {
  const out = [
    'C:\\Users\\me\\scoop\\shims\\typst.exe',
    'C:\\Users\\me\\AppData\\Local\\Microsoft\\WinGet\\Links\\typst.exe',
    'C:\\Users\\me\\AppData\\Local\\nta\\typst.cmd',
    'not a path',
    '',
  ].join('\r\n')
  const found = whereOf(out, ['typst'])
  expect(found.get('typst')).toBe('C:\\Users\\me\\scoop\\shims\\typst.exe')
  const cmdOnly = whereOf('C:\\Users\\me\\bin\\typst.cmd\nC:\\Users\\me\\bin\\typst.bat\n', ['typst'])
  expect(cmdOnly.get('typst')).toBe('C:\\Users\\me\\bin\\typst.cmd')
  expect(whereOf('', ['typst']).get('typst')).toBe('')
  expect(whereOf(out, ['typst', 'code']).get('code')).toBe('')
  // The folders the mod falls back to, after the PATH: the installer's own first.
  expect(WIN_TYPST_FALLBACKS[0]).toBe('~/AppData/Local/cc-intelligent-ui/bin/typst.exe')
  expect(WIN_TYPST_FALLBACKS).toContain('~/scoop/shims/typst.exe')
  expect(WIN_TYPST_FALLBACKS.every(p => p.endsWith('typst.exe'))).toBe(true)
})

test('the Typst hint on Windows names winget and scoop; macOS and Linux keep theirs', () => {
  expect(typstHintOf(false, true)).toContain('winget install --id Typst.Typst')
  expect(typstHintOf(false, true)).toContain('scoop install typst')
  expect(noTypstOf(false, true)).toContain('winget')
  expect(typstHintOf(true)).toBe('brew install typst')
  expect(typstHintOf(false)).toContain('cargo install')
})

// ---- Fonts and the terminal -----------------------------------------------

test('a Windows terminal font: Cascadia Mono when it is installed, else Consolas', () => {
  expect(winTermFontOf(['CascadiaMono.ttf', 'consola.ttf'])).toBe('Cascadia Mono')
  expect(winTermFontOf(['CascadiaCode.ttf'])).toBe('Cascadia Mono')
  expect(winTermFontOf(['consola.ttf'])).toBe('Consolas')
  expect(winTermFontOf([])).toBe('')
})

test('the Windows Terminal profile font: its own font, else profiles.defaults, else none (the app\'s own default)', () => {
  const settings = {
    defaultProfile: '{1111}',
    profiles: {
      defaults: { font: { face: 'Default Face' } },
      list: [{ guid: '{1111}', name: 'PowerShell', font: { face: 'Cascadia Cove NF' } }, { guid: '{2222}', name: 'Ubuntu', fontFace: 'Old Style' }],
    },
  }
  expect(winTerminalFontOf(settings)).toBe('Cascadia Cove NF')
  expect(winTerminalFontOf(settings, '{2222}')).toBe('Old Style')
  expect(winTerminalFontOf(settings, 'PowerShell')).toBe('Cascadia Cove NF')
  expect(winTerminalFontOf({ profiles: { defaults: { font: { face: 'Default Face' } }, list: [] } })).toBe('Default Face')
  expect(winTerminalFontOf({})).toBe('')
  expect(winTerminalFontOf(null)).toBe('')
})

test('Windows light or dark: AppsUseLightTheme from the registry (0 is dark)', () => {
  const reg = '\r\nHKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize\r\n    AppsUseLightTheme    REG_DWORD    0x1\r\n'
  expect(winModeOf(reg)).toBe('light')
  expect(winModeOf(reg.replace('0x1', '0x0'))).toBe('dark')
  expect(winModeOf('')).toBe(null)
  expect(winModeOf('    Other    REG_DWORD    0x1')).toBe(null)
})

// ---- Opening ---------------------------------------------------------------

test('a click on Windows opens with FileProtocolHandler, in the background, and a file that would run is only copied', () => {
  expect(openArgv({ kind: 'web', href: 'https://example.com/a?b=1' }, { isMac: false, isWindows: true, use: { kind: 'app' } })).toEqual([...WIN_OPENER, 'https://example.com/a?b=1'])
  expect(openArgv({ kind: 'file', path: 'C:\\w\\a.png' }, { isMac: false, isWindows: true, use: { kind: 'app' } })).toEqual([...WIN_OPENER, 'C:\\w\\a.png'])
  // A script or a .bat runs when opened: it is copied, not opened.
  expect(openArgv({ kind: 'file', path: 'C:\\w\\run.ps1' }, { isMac: false, isWindows: true, use: { kind: 'app' } })).toBe(null)
  expect(openArgv({ kind: 'file', path: 'C:\\w\\run.bat' }, { isMac: false, isWindows: true, use: { kind: 'app' } })).toBe(null)
  // A known editor runs at its Windows path.
  expect(openArgv({ kind: 'file', path: 'C:\\w\\a.ts', line: 3 }, { isMac: false, isWindows: true, use: { kind: 'known', name: 'code', bin: 'C:\\bin\\code.cmd' } })).toEqual(['C:\\bin\\code.cmd', '-g', 'C:\\w\\a.ts:3'])
  // macOS and Linux are unchanged.
  expect(openArgv({ kind: 'web', href: 'https://x.dev' }, { isMac: true, use: { kind: 'app' } })).toEqual(['open', 'https://x.dev'])
  expect(openArgv({ kind: 'web', href: 'https://x.dev' }, { isMac: false, use: { kind: 'app' } })).toEqual(['xdg-open', 'https://x.dev'])
})

test('a Windows open starts the program itself, with no shell: a link or a path is never a command', () => {
  // The program and its arguments go to $.process.spawn as they are.
  expect(winOpenArgv([...WIN_OPENER, 'https://example.com/a?b=1&c=2'])).toEqual([...WIN_OPENER, 'https://example.com/a?b=1&c=2'])
  expect(winOpenArgv([...WIN_OPENER, 'C:\\a b\\c.png'])).toEqual([...WIN_OPENER, 'C:\\a b\\c.png'])
  expect(winOpenArgv(['C:\\bin\\code.cmd', '-g', 'C:\\a b\\c.ts:3'])).toEqual(['C:\\bin\\code.cmd', '-g', 'C:\\a b\\c.ts:3'])
  // A link with shell operators is passed through untouched: there is no
  // cmd.exe to read `&`, `|`, `%` or a redirect.
  const hostile = 'https://x.dev/?a=1&calc.exe%0A&b=|whoami'
  expect(winOpenArgv([...WIN_OPENER, hostile])!.at(-1)).toBe(hostile)
  // A program by its name: a plain name Windows can run, and no path or
  // operator in it.
  expect(winProgramOf('rundll32.exe')).toBe(true)
  expect(winProgramOf('code.cmd')).toBe(true)
  expect(winProgramOf('C:\\bin\\code.cmd')).toBe(false)
  expect(winProgramOf('a b.exe')).toBe(false)
  expect(winProgramOf('a|b.exe')).toBe(false)
  expect(winProgramOf('%TEMP%\\a.exe')).toBe(false)
  expect(winProgramOf('https://x.dev')).toBe(false)
  expect(winOpenArgv(['https://x.dev/a'])).toBe(null)
  // detachedWin is the Windows form; detachedArgv stays for sh.
  expect(detachedWin(['rundll32.exe', 'url.dll,FileProtocolHandler', 'https://x.dev'])).toEqual(['rundll32.exe', 'url.dll,FileProtocolHandler', 'https://x.dev'])
  expect(detachedArgv(['a'])[0]).toBe('sh')
})

// ---- The clipboard and the selection --------------------------------------

test('a pasted image path from the clipboard: a Windows path with a drive is a path too', () => {
  const o = { cwd: 'C:/w/app', home: 'C:/Users/me', isWindows: true }
  // Explorer's Copy as path gives a quoted path with backslashes.
  expect(clipImagePaths('"C:\\w\\My Shot.png"', o)).toEqual(['C:/w/My Shot.png'])
  expect(clipImagePaths('C:\\w\\shot.png', o)).toEqual(['C:/w/shot.png'])
  expect(clipImagePaths('C:/w/shot.png', o)).toEqual(['C:/w/shot.png'])
  expect(clipImagePaths('file:///C:/w/a.png', o)).toEqual(['C:/w/a.png'])
  expect(clipImagePaths('\\\\\\\\server\\\\share\\\\a.png', o)).toEqual(['//server/share/a.png'])
  expect(clipImagePaths('C:\\w\\notes.txt', o)).toBe(null)
  // macOS and Linux are unchanged (a drive letter is not a path there).
  expect(clipImagePaths('/t/shot.png', { cwd: '/w', home: '/h' })).toEqual(['/t/shot.png'])
})

test('picture select works on Windows (it is Claude Code\'s own Client), and the /iui grab hint says what is missing', () => {
  const base = { isMac: false, hostOs: 'Windows', isRemote: false, isOn: true, none: false, drawn: true, running: true, way: null }
  expect(hintText(base)).toBe('off (no clipboard watcher on Windows: /iui grab reads the selection)')
  expect(hintText({ ...base, isRemote: true })).toBe('off (ssh)')
})

// ---- /iui setup -----------------------------------------------------------

test('/iui setup changes no file on Windows: it names the variables and a kitty-capable terminal', () => {
  expect(shellRcOf({ shell: 'C:/Windows/System32/bash.exe', home: 'C:/Users/me', isMac: false, isWindows: true })).toBe(null)
  expect(SETUP_WINDOWS).toContain('CLAUDE_CODE_FORCE_TERMINAL_IMAGES=1')
  expect(SETUP_WINDOWS).toContain('IUI_FORCE=1')
  expect(SETUP_WINDOWS).toContain('microsoft/terminal#8389')
})

// ---- The files of a folder ------------------------------------------------

test('a folder\'s files, and the claude- folders: only files, only folders', () => {
  const entries = [{ name: 'a.typ', kind: 'file' }, { name: 'packages', kind: 'dir' }, { name: 'b.png', kind: 'file' }]
  expect(winFileNames(entries)).toEqual(['a.typ', 'b.png'])
  expect(winClaudeTemps([{ name: 'claude-1', kind: 'dir' }, { name: 'other', kind: 'dir' }])).toEqual(['claude-1'])
})

// ---- Paths in an answer ---------------------------------------------------

test('a Windows path in an answer (with backslashes) is a file: copied, opened and linked to', () => {
  // The forward-slash form, which every host call takes on Windows.
  expect(fileOf('C:\\src\\a.ts')).toEqual({ path: 'C:/src/a.ts', label: 'C:\\src\\a.ts' })
  expect(fileOf('C:\\src\\a.ts:12:5')).toEqual({ path: 'C:/src/a.ts', label: 'C:\\src\\a.ts:12:5' })
  expect(fileOf('..\\src\\a.png')).toEqual({ path: '../src/a.png', label: '..\\src\\a.png' })
  expect(fileOf('\\\\server\\share\\a.ts')).toEqual({ path: '//server/share/a.ts', label: '\\\\server\\share\\a.ts' })
  // Not a path: no extension, an illegal character, or a URL.
  expect(fileOf('C:\\src\\a')).toBe(null)
  expect(fileOf('a\\b\\c|d.js')).toBe(null)
  expect(fileOf('C:\\a\\b.ts://')).toBe(null)
  // macOS and Linux paths are unchanged.
  expect(fileOf('/w/a.ts')).toEqual({ path: '/w/a.ts', label: '/w/a.ts' })
  expect(fileOf('w/a.ts:3')).toEqual({ path: 'w/a.ts', label: 'w/a.ts:3' })
  expect(fileOf('e.g.', true)).toBe(null)
})

// ---- The review's cases ----------------------------------------------------

test('the doc JSON is written where the compile reads it: one path for the stage and the inputs', () => {
  // The doc sits in the key folder, beside the run folder, and Typst reads it
  // at <run><docIn>; the stage writes it there (one mapping, no doc.json/doc.json).
  const run = 'C:/Users/me/AppData/Local/cc-intelligent-ui/cache/k/r-1'
  expect(winDocIn(run)).toBe('/c/Users/me/AppData/Local/cc-intelligent-ui/cache/k/doc.json')
  expect(`${run}${winDocIn(run)}`).toBe('C:/Users/me/AppData/Local/cc-intelligent-ui/cache/k/r-1/c/Users/me/AppData/Local/cc-intelligent-ui/cache/k/doc.json')
  expect(winDocIn(run)).not.toContain('doc.json/doc.json')
  // The theme is read from its copy in the stage, at its own path in the root.
  expect(winThemeIn('C:/plug/render/themes/claude-code')).toBe('/c/plug/render/themes/claude-code')
  expect(winThemeIn('C:/Users/me/.claude/cc-intelligent-ui/themes/mine')).toBe('/c/Users/me/.claude/cc-intelligent-ui/themes/mine')
})

test('an image named by a Windows path reaches the allow-list as a path in the root', () => {
  // `![P](C:\work\plot.png)` in an answer: a drive path is no URL scheme, and
  // the allow-list Typst reads has the root form of the file.
  expect(isDrivePath('C:\\work\\plot.png')).toBe(true)
  expect(isDrivePath('C:/work/plot.png')).toBe(true)
  expect(isDrivePath('https://x.dev/a.png')).toBe(false)
  expect(localImages('![P](C:\\work\\plot.png)')).toEqual(['C:\\work\\plot.png'])
  expect(localImages('![P](C:/work/plot.png)')).toEqual(['C:/work/plot.png'])
  expect(localImages('![P](https://x.dev/a.png)')).toEqual([])
  // The file as Typst gets it: relative to its base, or its drive in the root.
  expect(imagePathOf('C:\\work\\plot.png', 'C:/base')).toBe('C:/work/plot.png')
  expect(imagePathOf('pic.png', 'C:/base')).toBe('C:/base/pic.png')
  expect(rootPathOf('C:/work/plot.png', true)).toBe('/c/work/plot.png')
})

test('a program by its path opens as it is; a link never becomes a command', () => {
  // The editor `where` found: a path, started as it is by $.
  expect(winOpenArgv(['C:\\Users\\me\\bin\\code.cmd', '-g', 'C:\\a.ts'])).toEqual(['C:\\Users\\me\\bin\\code.cmd', '-g', 'C:\\a.ts'])
  // A link with a shell operator: passed through, never run as a command.
  expect(winOpenArgv(['rundll32.exe', 'url.dll,FileProtocolHandler', 'https://x.dev/?a=1&calc.exe'])).toEqual([
    'rundll32.exe', 'url.dll,FileProtocolHandler', 'https://x.dev/?a=1&calc.exe',
  ])
})

test('a Windows compile names the doc once and the theme from the stage (the review\'s case)', () => {
  // What typstInputs gives a Windows run: both are paths in the root, at the
  // places the stage puts them, and the doc ends in doc.json once.
  const dir = 'C:/Users/me/AppData/Local/cc-intelligent-ui/cache/k'
  const run = `${dir}/r-1`
  const job = {
    key: 'k', requestId: 'r', text: 'Text.', columns: 80, cell: DEFAULT_CELL, theme: 'dark', size: 100, grid: true,
    themeDir: 'C:/plug/render/themes/claude-code', env: env(), epoch: 0,
  } as Parameters<typeof typstInputs>[0]
  const win = typstInputs(job, ['Text.'], dir, false, run)
  // The review's case: <run>/c/<cache>/doc.json, never doc.json/doc.json.
  expect(win.inputs.doc).toBe(`${run}/c/Users/me/AppData/Local/cc-intelligent-ui/cache/k/doc.json`)
  expect(win.inputs.doc!.toString().endsWith('doc.json')).toBe(true)
  expect(win.inputs.doc!.toString().split('doc.json').length).toBe(2)
  expect(win.inputs['theme-dir']).toBe('/c/plug/render/themes/claude-code')
  expect(win.inputs.platform).toBe('windows')
  // macOS and Linux keep the native paths.
  const posix = typstInputs({ ...job, env: env({ win: undefined, isMac: true, root: '/plug' }) }, ['Text.'], '/tmp/k', false)
  expect(posix.inputs.doc).toBe('/tmp/k/doc.json')
  expect(posix.inputs['theme-dir']).toBe('C:/plug/render/themes/claude-code')
  expect(posix.inputs.platform).toBe(undefined)
})
