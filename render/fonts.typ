// Font lists shared by md.typ and measure.typ. They come from the active
// theme (theme.typ: `fonts.body` and `fonts.code`, merged over vscode).
#import "theme.typ": fonts
// The terminal's own font first for body text, so the hooks module sizes it
// exactly as the terminal's text.
#let term-font = sys.inputs.at("term-font", default: "")
// The platform the mod runs on, named by the hooks module (`platform=windows`
// there: Typst itself has no OS to ask). A theme's font list is the macOS
// one, and Windows has none of those fonts, so the fonts every Windows 10 and
// 11 has come after it: Segoe UI, then Arial (text), Consolas, then Courier
// New (code). Typst takes each glyph from the first font that has it, so a
// font here costs nothing where a theme's own font is there.
#let is-windows = sys.inputs.at("platform", default: "") == "windows"
#let system-fonts = if is-windows {
  (body: ("Segoe UI", "Arial"), code: ("Consolas", "Courier New"))
} else { (body: (), code: ()) }
#let sans = (if term-font != "" { (term-font,) } else { () }) + fonts.body + system-fonts.body
#let mono-base = fonts.code + system-fonts.code
// The row grid (md.typ, grid=1): the ink of a line of the current text
// (needs context), "bdfhkl" `up` from the baseline and "gjpqy" `down`, and
// the height its line box `need`s (the ink and 0.1em; md.typ rounds it up
// to whole rows).
#let line-ink() = {
  let up = measure(text(top-edge: "bounds", bottom-edge: "baseline", "bdfhkl")).height
  let down = measure(text(top-edge: "baseline", bottom-edge: "bounds", "gjpqy")).height
  (up: up, down: down, need: up + down + 0.1em.to-absolute())
}
