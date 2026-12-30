// What is remembered on this device. Storage can be missing or throw (private windows, blocked data), and what is in it can be anything:
// every read is checked, every failure is silent, and the app works without it.
import { DEFAULT_SETTINGS, type Settings } from '../core/verdict.js'
import type { Lang } from './i18n.js'

export interface KV { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

export function safeGet(kv: KV | undefined, key: string): string | null { try { return kv?.getItem(key) ?? null } catch { return null } }
export function safeSet(kv: KV | undefined, key: string, value: string | null): void {
  try { if (value === null) kv?.removeItem(key); else kv?.setItem(key, value) } catch { /* nothing to do */ }
}

/** Settings from storage: anything unexpected falls back to the default, field by field. */
export function parseSettings(raw: string | null): Settings {
  const d = DEFAULT_SETTINGS
  try {
    const o = JSON.parse(raw ?? 'null') as Partial<Settings> | null
    if (!o || typeof o !== 'object') return d
    const bool = (v: unknown, dflt: boolean) => (typeof v === 'boolean' ? v : dflt)
    const r = (o.rules ?? {}) as Partial<Settings['rules']>
    return {
      rules: { repeatedText: bool(r.repeatedText, d.rules.repeatedText), sameToMany: bool(r.sameToMany, d.rules.sameToMany), burst: bool(r.burst, d.rules.burst), linkOnly: bool(r.linkOnly, d.rules.linkOnly), mentionFlood: bool(r.mentionFlood, d.rules.mentionFlood), notText: bool(r.notText, d.rules.notText), outsideNetwork: bool(r.outsideNetwork, d.rules.outsideNetwork) },
      maxDistance: o.maxDistance === 1 || o.maxDistance === 2 ? o.maxDistance : d.maxDistance,
      burstEvents: d.burstEvents,
    }
  } catch { return d }
}

export type FontSize = 'small' | 'normal' | 'large' | 'xlarge'
export const FONT_SIZES: readonly FontSize[] = ['small', 'normal', 'large', 'xlarge']
export const parseFont = (raw: string | null): FontSize => (FONT_SIZES as readonly string[]).includes(raw ?? '') ? (raw as FontSize) : 'normal'

/** What Following shows: the people you follow, or the wider network (the people they follow). */
export type FeedMode = 'follows' | 'network' | 'popular' | 'highlights' | 'tags'
export const parseFeedMode = (raw: string | null): FeedMode => (raw === 'network' || raw === 'popular' || raw === 'highlights' || raw === 'tags' ? raw : 'follows')
/** The #tags the reader follows (this device only): lower case, without the #, at most 20. */
export const MAX_TAGS = 20
export function parseTags(raw: string | null): string[] {
  try { const v = JSON.parse(raw ?? '[]') as unknown; return Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && /^[\p{L}\p{N}_-]{1,60}$/u.test(x)).map((x) => x.toLowerCase()))].slice(0, MAX_TAGS) : [] } catch { return [] }
}

/** What the round picture of an account is made of. Nothing is loaded in any of them. */
export type AvatarStyle = 'initials' | 'robots' | 'pixels' | 'halloween' | 'christmas'
export const AVATAR_STYLES: readonly AvatarStyle[] = ['initials', 'robots', 'pixels', 'halloween', 'christmas']
export const parseAvatars = (raw: string | null): AvatarStyle => ((AVATAR_STYLES as readonly string[]).includes(raw ?? '') ? (raw as AvatarStyle) : 'initials')

/** Reposts are shown unless the reader switched them off. */
export const parseReposts = (raw: string | null): boolean => raw !== '0'
/** Replies of the people you follow, in Following: off unless turned on. */
export const parseReplies = (raw: string | null): boolean => raw === '1'

export const parseLang = (raw: string | null): Lang | null => (raw === 'en' || raw === 'es' ? raw : null)

export function parseWords(raw: string | null): string[] {
  return [...new Set((raw ?? '').split('\n').map((w) => w.trim().toLowerCase().slice(0, 60)).filter(Boolean))].slice(0, 100)
}

/** The reader's choice of theme: 'halloween', 'default', or null when they never chose (then the season decides). */
export type ThemeChoice = 'halloween' | 'default' | null
export const parseTheme = (raw: string | null): ThemeChoice => (raw === 'halloween' || raw === 'default' ? raw : null)
/** From 24 October to 1 November (local date): the weeks around Halloween. */
export const inHalloweenSeason = (d: Date): boolean => (d.getMonth() === 9 && d.getDate() >= 24) || (d.getMonth() === 10 && d.getDate() === 1)
/** What is shown: an explicit choice always wins; without one, the season decides. */
export const halloweenOn = (choice: ThemeChoice, now: Date): boolean => (choice === null ? inHalloweenSeason(now) : choice === 'halloween')
/** The same for the Christmas theme, kept apart: 'christmas', 'default', or null (the season decides). */
export type XmasChoice = 'christmas' | 'default' | null
export const parseXmas = (raw: string | null): XmasChoice => (raw === 'christmas' || raw === 'default' ? raw : null)
/** From 1 December to 6 January (local date): Christmas up to Epiphany. */
export const inChristmasSeason = (d: Date): boolean => d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6)
export const christmasOn = (choice: XmasChoice, now: Date): boolean => (choice === null ? inChristmasSeason(now) : choice === 'christmas')
/** The festive theme shown, if any: the two seasons never meet, and a Halloween switched on by hand wins over the Christmas season. */
export type Festive = 'halloween' | 'christmas' | null
export const festiveOn = (theme: ThemeChoice, xmas: XmasChoice, now: Date): Festive => (halloweenOn(theme, now) && !(theme === null && xmas === 'christmas') ? 'halloween' : christmasOn(xmas, now) ? 'christmas' : null)

/** Light or dark: chosen, or following the system ('auto'). Dark by default, as Quill always was. */
export type Scheme = 'dark' | 'light' | 'auto'
export const SCHEMES: readonly Scheme[] = ['dark', 'light', 'auto']
export const parseScheme = (raw: string | null): Scheme => (raw === 'light' || raw === 'auto' ? raw : 'dark')
