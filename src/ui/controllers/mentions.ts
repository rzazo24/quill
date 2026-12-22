// The bookkeeping of Mentions: what is new around the reader's notes since the last visit (the number on the tab, looked for about once a minute),
// and the followers ever seen (only a lower bound: each relay knows part of them), with when Quill first saw each new one. Building the Mentions
// page itself stays with the other pages: it reads and moves the marks through the accessors returned here.
import type { Context, Settings } from '../../core/verdict.js'
import { countNew, loadActivity, parseKnown, type Activity } from '../../data/activity.js'
import type { Fetcher } from '../../net/fetcher.js'
import { safeGet, safeSet, type KV } from '../store.js'

export interface MentionsDeps {
  kv?: KV
  fetcher: Fetcher & { clear(): void }
  me: () => string | null
  /** The account loaded (nothing is looked for before). */
  session: () => unknown
  ctx: () => Context
  settings: () => Settings
  nowMs?: () => number
  nowSec: () => number
  /** Is Mentions the page on screen? (then the page itself works out what is new) */
  onMentions: () => boolean
  draw: () => void
  /** Something newer than the numbers of a note of the reader's: they are counted again. */
  recountAfter: (a: Activity) => void
}

export function createMentions(d: MentionsDeps) {
  const kv = d.kv
  const nowMs = () => d.nowMs?.() ?? Date.now()
  // activity around my notes: what is new since the last time the Mentions tab was open
  const seenKey = () => `seen:${d.me()}`
  let seenAt: number | null = null // unix seconds of the last visit to Mentions
  let markFrom: number | null = null // while Mentions is open: notes newer than this are marked as new
  let badge = 0
  // followers: the ones ever seen (it only grows: relays each return only part of them), and, while Mentions is open, the set as it was when it was opened
  const followersKey = () => `followers:${d.me()}`
  let knownFollowers: Set<string> | null = null
  let followersMark: ReadonlySet<string> | null = null
  const loadKnown = () => { knownFollowers ??= parseKnown(safeGet(kv, followersKey())); return knownFollowers }
  // when Quill first saw each follower (unix seconds): only for those that came after the first look (the ones already there then have no date)
  const sinceKey = () => `followersSince:${d.me()}`
  const loadSince = (): Record<string, number> => { try { const v = JSON.parse(safeGet(kv, sinceKey()) ?? '{}') as unknown; return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, number>) : {} } catch { return {} } }
  const saveKnown = (s: Set<string>, fresh: readonly string[] = [], when?: ReadonlyMap<string, number>) => { // `fresh`: the ones counted as new followers (the only ones dated: a follower a relay
    const before = loadKnown()                                              // had missed before is not new, and gets no date)
    if (before && fresh.length) {
      const since = loadSince(), now = d.nowSec(); let changed = false
      for (const k of fresh) if (s.has(k) && !before.has(k) && typeof since[k] !== 'number') { since[k] = Math.min(now, when?.get(k) ?? now); changed = true } // the date of their list, if known: when they followed, not when Quill was opened
      if (changed) safeSet(kv, sinceKey(), JSON.stringify(since))
    }
    if (before) { const since = loadSince(), gone = Object.keys(since).filter((k) => !s.has(k)); if (gone.length) { for (const k of gone) delete since[k]; safeSet(kv, sinceKey(), JSON.stringify(since)) } } // stopped following: a return is a new date
    knownFollowers = s; safeSet(kv, followersKey(), JSON.stringify([...s]))
  }
  // the newest list of every known follower is checked now and then (not at every look): that is how somebody who stopped following is noticed
  // (it brings the whole list of each one, from every relay: tens of MB), so when it was last done is remembered between visits
  const VERIFY_EVERY_MS = 6 * 3_600_000
  const verifiedKey = () => `followersVerified:${d.me()}`
  const lastVerify = () => { const n = Number(safeGet(kv, verifiedKey())); return Number.isFinite(n) && n <= nowMs() ? n : 0 }
  const activityOptions = () => ({ known: loadKnown() ?? undefined, verifyKnown: lastVerify() === 0 || nowMs() - lastVerify() > VERIFY_EVERY_MS })
  /** Who stopped following is forgotten (they count again as new if they come back), and the check is remembered. */
  const afterActivity = (a: Activity, verified: boolean) => {
    if (verified) safeSet(kv, verifiedKey(), String(nowMs()))
    // a reaction, repost or reply that arrived after a note's numbers were counted: count that note again (the PWA can stay open for hours)
    d.recountAfter(a)
    if (!a.gone.length) return
    const gone = new Set(a.gone)
    for (const k of gone) followersSeen.delete(k)
    if (knownFollowers) saveKnown(new Set([...knownFollowers].filter((k) => !gone.has(k))))
  }
  const followersSeen = new Set<string>() // everybody seen following you since this page opened (the known ones are in `knownFollowers`)
  /** How many accounts have been seen following the reader: only a lower bound (each relay knows part of them), and it only grows. Null while nothing has been looked at yet. */
  const followerCount = (): number | null => { const k = loadKnown(); return k === null && followersSeen.size === 0 ? null : new Set([...(k ?? []), ...followersSeen]).size }
  const loadSeen = () => { const n = Number(safeGet(kv, seenKey())); seenAt = Number.isInteger(n) && n > 0 ? n : null }
  const markSeen = () => { seenAt = d.nowSec(); safeSet(kv, seenKey(), String(seenAt)); badge = 0 }

  /** Looks for what is new around my notes since the last visit to Mentions and shows how many things the filter lets through as a number on the tab. */
  // One look at a time: every time the feed is built it asks for one, and three at once at the start each asked for every follower's list. A look asked
  // for while another runs is made after it (once): by then only what is new is asked for.
  let looking: Promise<void> | null = null, again = false
  function poll(): Promise<void> {
    if (looking) { again = true; return looking }
    return (looking = (async () => { do { again = false; await look() } while (again) })().finally(() => { looking = null }))
  }
  async function look(): Promise<void> {
    const who = d.me()
    if (!d.me() || !d.session() || d.onMentions()) return
    if (seenAt === null) loadSeen()
    try {
      d.fetcher.clear()
      // only what is new since the last visit to Mentions (with two minutes of margin), unless it is time to check every follower again (then everything)
      const base = activityOptions(), incremental = seenAt !== null && loadKnown() !== null && !base.verifyKnown
      const opts = incremental ? { ...base, since: seenAt! - 120 } : base, a = await loadActivity(d.fetcher, d.ctx(), d.settings(), opts)
      if (d.me() !== who) return // another account now: this says nothing about it
      const before = followerCount()
      afterActivity(a, !!opts.verifyKnown)
      if (loadKnown() === null) saveKnown(new Set(a.followers)) // the first look at followers only learns who they are
      for (const k of a.followers) followersSeen.add(k)
      if (seenAt === null) { markSeen(); d.draw(); return } // first run: start counting from now, do not greet with a pile
      const n = countNew(a, seenAt, knownFollowers!).shown
      if (n !== badge || followerCount() !== before) { badge = n; d.draw() }
    } catch { /* a failed look says nothing */ }
  }
  return {
    get seenAt() { return seenAt },
    get markFrom() { return markFrom }, set markFrom(v: number | null) { markFrom = v },
    get followersMark() { return followersMark }, set followersMark(v: ReadonlySet<string> | null) { followersMark = v },
    get badge() { return badge },
    followersSeen, loadKnown, loadSince, saveKnown, activityOptions, afterActivity, followerCount, loadSeen, markSeen, poll,
    /** Leaving Mentions: the next visit marks as new what came after it. */
    unmark: () => { markFrom = null; followersMark = null },
    /** Switching account: nothing remembered about the notifications of the previous one may leak into the next. */
    reset: () => { seenAt = null; markFrom = null; badge = 0; knownFollowers = null; followersMark = null; followersSeen.clear() },
  }
}
