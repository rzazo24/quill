// Accounts that send the same thing to many people: the airdrop and "claim your reward" bots answer whatever note they find with one text or one link.
// Seen from a single thread each looks like one ordinary reply; their own recent notes show the pattern. Pure: given an author's recent notes, how many
// different people got the same text, or a link to the same page.
import type { Event } from 'nostr-tools'
import { normalizeText } from './text.js'

/** Different people that must get the same thing before an account counts. */
export const SPRAY_PEOPLE = 3
/** A text long enough to be a message of its own, not a greeting: 8 words, or 40 characters once tidied. */
const distinctive = (text: string): boolean => text.split(' ').filter(Boolean).length >= 8 || text.length >= 40

/** The pages linked in a note, as keys: any page whole; a site's front page by its name alone, and only when the link carries a query (the bots' links
 *  differ only in a ?ref= code: someone sharing their own website in several answers is not that). Pictures and videos are left out: the same meme in
 *  answer to many people is how people talk, not an advert. */
const MEDIA = /\.(jpe?g|png|gif|webp|avif|mp4|webm|mov|m4v|mp3)$/i
const linksOf = (content: string): string[] => [...content.matchAll(/https?:\/\/[^\s)>\]"']+/gi)].map((m) => {
  try {
    const u = new URL(m[0]), path = u.pathname.replace(/\/+$/, '')
    if (MEDIA.test(path)) return ''
    return path ? `${u.hostname.toLowerCase()}${path}${u.search}` : u.search ? u.hostname.toLowerCase() : ''
  } catch { return '' }
}).filter(Boolean)

/** For each author with notes in the list: the largest number of different people (p tags, not themselves) that got one same text or one same link, sent
 *  in at least `min` different notes. Only
 *  authors at or over `min` are returned. A text must be distinctive (at least 8 words or 40 characters once tidied): "gm" or "Thank you so much!" to
 *  many people is just manners. */
export function sprayersFrom(events: Event[], min = SPRAY_PEOPLE): Map<string, number> {
  const per = new Map<string, Map<string, { to: Set<string>; notes: number }>>() // author → what they sent → to whom, in how many notes
  for (const e of events) {
    if (e.kind !== 1) continue
    const to = e.tags.filter((t) => t[0] === 'p' && t[1] && t[1] !== e.pubkey).map((t) => t[1]!)
    if (!to.length) continue
    const text = normalizeText(e.content.replace(/https?:\/\/\S+/gi, ' ').replace(/nostr:[a-z0-9]+/gi, ' '))
    const keys = [...(distinctive(text) ? [`t:${text}`] : []), ...linksOf(e.content).map((l) => `l:${l}`)]
    if (!keys.length) continue
    const mine = per.get(e.pubkey) ?? new Map<string, { to: Set<string>; notes: number }>(); per.set(e.pubkey, mine)
    for (const k of new Set(keys)) { const s = mine.get(k) ?? { to: new Set<string>(), notes: 0 }; s.notes++; for (const p of to) s.to.add(p); mine.set(k, s) }
  }
  const out = new Map<string, number>()
  // one reply in a thread tags everybody in it: what counts is the same thing in `min` different notes, reaching `min` different people
  for (const [author, sent] of per) { const most = Math.max(0, ...[...sent.values()].filter((s) => s.notes >= min).map((s) => s.to.size)); if (most >= min) out.set(author, most) }
  return out
}
