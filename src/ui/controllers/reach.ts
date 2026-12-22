// What each of the reader's notes got from others (reactions, reposts, replies): asked for a few at a time once the page is up, remembered, and asked
// again when Mentions brings something newer than the count. The page is drawn again with the numbers, then once more with the names they need.
import type { Event as NostrEvent } from 'nostr-tools'
import { threadRefs } from '../../core/thread.js'
import type { Context } from '../../core/verdict.js'
import { reactionTarget, type Activity } from '../../data/activity.js'
import { loadReach, type Reach } from '../../data/reach.js'
import type { Fetcher } from '../../net/fetcher.js'

export interface ReachDeps {
  fetcher: Fetcher
  me: () => string | null
  /** The account loaded: an answer for another one (or for an account loaded again) is dropped. */
  session: () => unknown
  ctx: () => Pick<Context, 'me' | 'muted'>
  verify?: (e: NostrEvent) => boolean
  nowMs?: () => number
  load: () => void
  nameKeys: (keys: string[]) => Promise<void>
}

export function createReach(d: ReachDeps) {
  const reachMap = new Map<string, Reach>() // what each of the reader's notes got from others (reactions, reposts, replies), filled in after the page is up
  const reachAsked = new Set<string>()
  const reachAskedAt = new Map<string, number>() // note -> when its numbers were asked for (unix seconds)
  /** A note of the reader's drawn anywhere (Following, Mentions, a thread, the search…): its numbers are asked for, a few at a time. */
  const reachWanted = new Set<string>()
  let reachTimer: ReturnType<typeof setTimeout> | undefined
  function wantReach(id: string): void {
    if (reachAsked.has(id) || reachWanted.has(id)) return
    reachWanted.add(id)
    clearTimeout(reachTimer); reachTimer = setTimeout(() => { const ids = [...reachWanted]; reachWanted.clear(); queueReach(ids) }, 200)
  }
  /** Counts what the given notes got, a moment after the page is up, and builds the page once more with the numbers (the answers are remembered: no new questions). */
  function queueReach(ids: string[]): void {
    const todo = ids.filter((id) => !reachAsked.has(id))
    if (!todo.length || !d.session()) return // no account loaded (signing out, or loading again): asked for when the note is next drawn
    const now = Math.floor((d.nowMs?.() ?? Date.now()) / 1000)
    for (const id of todo) { reachAsked.add(id); reachAskedAt.set(id, now) }
    const who = d.me(), s = d.session()
    setTimeout(() => {
      if (!who || d.me() !== who || d.session() !== s) return
      void loadReach(d.fetcher, todo, d.ctx(), d.verify).then(async (found) => {
        if (d.me() !== who || d.session() !== s) return
        for (const [id, r] of found) reachMap.set(id, r)
        if (!found.size) return
        d.load() // the numbers at once; the names of who reacted are only needed when the list is opened
        await d.nameKeys([...new Set([...found.values()].flatMap((r) => [...(r.who?.reactions.flatMap(([, k]) => k) ?? []), ...(r.who?.reposts ?? [])]))].slice(0, 300)).catch(() => {}) // the names the list of who reacted needs
        d.load() // again, with the names (the answers are remembered: nothing is asked again)
      }).catch(() => { /* a failed count only means no numbers */ })
    }, 150)
  }
  /** A reaction, repost or reply that arrived after a note's numbers were counted: count that note again (the PWA can stay open for hours). */
  function recountAfter(a: Activity): void {
    const stale = new Set<string>()
    const check = (id: string | undefined, at: number) => { const asked = reachAskedAt.get(id ?? ''); if (id && asked !== undefined && at >= asked - 60) stale.add(id) }
    for (const j of [...a.reactions, ...a.reposts]) check(reactionTarget(j.event), j.event.created_at)
    for (const j of a.notes) check(threadRefs(j.event).reply, j.event.created_at)
    if (stale.size) { for (const id of stale) { reachAsked.delete(id); reachAskedAt.delete(id) } queueReach([...stale]) }
  }
  return {
    get: (id: string) => reachMap.get(id), want: wantReach, queue: queueReach, recountAfter,
    /** Refresh, or another account: everything is counted again. */
    clear: () => { reachMap.clear(); reachAsked.clear(); reachAskedAt.clear() },
  }
}
