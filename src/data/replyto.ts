// Whose note a reply answers, for the line above it in the feed ("In reply to Ana"). The tags often do not say it: they name everyone in the
// conversation without order. So it is taken from what is certain, and only the rest is asked of the relays, all in one question.
import type { Event } from 'nostr-tools'
import { threadRefs } from '../core/thread.js'
import type { Fetcher } from '../net/fetcher.js'

export const PARENTS_PATIENCE = 1500 // the feed does not wait longer than this to know whom a reply answers
const MAX_PARENTS = 100 // notes asked for at most

export interface ReplyTo { id: string; /** Absent when it could not be known. */ author?: string }

/** By reply id. `known`: notes already at hand (their authors need no question). A relay that fails or is slow only leaves some without an author. */
export async function replyTargets(f: Fetcher, replies: Event[], known: Event[] = [], patience = PARENTS_PATIENCE): Promise<Map<string, ReplyTo>> {
  const out = new Map<string, ReplyTo>(), authors = new Map([...known, ...replies].map((e) => [e.id, e.pubkey]))
  const missing = new Set<string>()
  for (const e of replies) {
    const { reply: id, people } = threadRefs(e)
    if (!id) continue
    const author = authors.get(id) ?? (people.length === 1 ? people[0] : undefined) // a single person named: it is them
    out.set(e.id, author ? { id, author } : { id })
    if (!author) missing.add(id)
  }
  if (!missing.size) return out
  const ids = [...missing].slice(0, MAX_PARENTS)
  const asked = f.query({ ids, limit: ids.length }).catch(() => [] as Event[])
  const found = new Map((await Promise.race([asked, new Promise<Event[]>((r) => setTimeout(() => r([]), patience))])).map((e) => [e.id, e.pubkey]))
  for (const to of out.values()) { const author = to.author ?? found.get(to.id); if (author) to.author = author }
  return out
}
