// How the page looks: text size, light/dark/automatic, the Halloween and Christmas themes, the avatars, and whether pictures load by themselves. Each
// is read from this device's storage, changed from Settings and stored again; the themes and the size are put on <html>. The app reads the values
// through this object and redraws or reloads when told to.
import { setFestive } from '../i18n.js'
import { festiveOn, parseAvatars, parseFont, parseScheme, parseTheme, parseXmas, safeGet, safeSet, type AvatarStyle, type FontSize, type KV, type Scheme, type ThemeChoice, type XmasChoice } from '../store.js'

export interface AppearanceDeps {
  kv?: KV
  root: HTMLElement
  nowMs?: () => number
  prefersLight?: () => boolean
  /** Reloads the page (the installed iPhone app only takes a new status bar colour that way). */
  reload?: () => void
  draw: () => void
  /** Builds the lists again (the cards keep what they were drawn with). */
  load: () => void
}

export function createAppearance(d: AppearanceDeps) {
  const kv = d.kv, root = d.root
  let font: FontSize = parseFont(safeGet(kv, 'font'))
  let realAvatars = safeGet(kv, 'realAvatars') === '1' // off unless turned on
  let autoImages = safeGet(kv, 'autoImages') === '1' // off unless chosen: a picture tells its site the reader's IP address
  let avatarStyle: AvatarStyle = parseAvatars(safeGet(kv, 'avatars'))
  let scheme: Scheme = parseScheme(safeGet(kv, 'scheme'))
  let themeChoice: ThemeChoice = parseTheme(safeGet(kv, 'theme')) // null: never chosen, so the season decides
  let xmasChoice: XmasChoice = parseXmas(safeGet(kv, 'xmas')) // the same for the Christmas theme
  const festive = () => festiveOn(themeChoice, xmasChoice, new Date(d.nowMs?.() ?? Date.now()))
  const halloween = () => festive() === 'halloween', christmas = () => festive() === 'christmas'
  const applyTheme = () => {
    const on = festive(), doc = root.ownerDocument
    if (on) doc.documentElement.setAttribute('data-theme', on); else doc.documentElement.removeAttribute('data-theme')
    const light = !on && (scheme === 'light' || (scheme === 'auto' && !!d.prefersLight?.())) // the festive themes are dark, whatever the scheme
    if (light) doc.documentElement.setAttribute('data-scheme', 'light'); else doc.documentElement.removeAttribute('data-scheme')
    // the browser's toolbar takes the page background (--bg); the installed iPhone app keeps what index.html says (it follows the system's mode)
    for (const m of doc.querySelectorAll('meta[name=theme-color]')) m.setAttribute('content', on === 'halloween' ? '#0f0a16' : on === 'christmas' ? '#0a1410' : light ? '#f5f7f9' : '#0b0f16')
    setFestive(on)
  }
  const applyFont = () => root.ownerDocument.documentElement.setAttribute('data-font', font)
  // The installed iPhone app paints the strip under the status bar once, when it opens, and keeps that colour after a change of theme (a dark strip over
  // a light page until it is reopened). So there a new theme reloads the page, which is what reopening does. In a browser it changes in place.
  const reloadIfInstalled = () => { const w = root.ownerDocument.defaultView as (Window & { navigator: Navigator & { standalone?: boolean } }) | null; if (w && (w.matchMedia?.('(display-mode: standalone)').matches || w.navigator.standalone === true)) d.reload?.() }
  return {
    get font() { return font }, get realAvatars() { return realAvatars }, get autoImages() { return autoImages }, get avatarStyle() { return avatarStyle }, get scheme() { return scheme },
    festive, halloween, christmas, applyTheme, applyFont,
    changeAvatars(a: AvatarStyle): void { avatarStyle = a; safeSet(kv, 'avatars', a === 'initials' ? null : a); d.load() }, // the cards are built once and kept: they are rebuilt with the new pictures
    changeAutoImages(on: boolean): void { autoImages = on; safeSet(kv, 'autoImages', on ? '1' : null); d.draw() },
    changeRealAvatars(on: boolean): void { realAvatars = on; safeSet(kv, 'realAvatars', on ? '1' : null); d.draw(); d.load() },
    changeScheme(x: Scheme): void { scheme = x; safeSet(kv, 'scheme', x === 'dark' ? null : x); applyTheme(); d.draw(); reloadIfInstalled() },
    changeTheme(on: boolean): void { themeChoice = on ? 'halloween' : 'default'; safeSet(kv, 'theme', themeChoice); if (on && xmasChoice === 'christmas') { xmasChoice = null; safeSet(kv, 'xmas', null) } applyTheme(); d.draw(); reloadIfInstalled() }, // an explicit choice, kept, wins over the season (one festive theme at a time: the other goes back to its season)
    changeXmas(on: boolean): void { xmasChoice = on ? 'christmas' : 'default'; safeSet(kv, 'xmas', xmasChoice); if (on && themeChoice === 'halloween') { themeChoice = null; safeSet(kv, 'theme', null) } applyTheme(); d.draw(); reloadIfInstalled() },
    changeFont(f: FontSize): void { font = f; safeSet(kv, 'font', f); applyFont(); d.draw() },
  }
}
