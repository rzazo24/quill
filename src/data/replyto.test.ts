import type { Event } from 'nostr-tools'
import { describe, expect, it } from 'vitest'
import { ev, pk } from '../core/testutil.js'
import { contextOf } from './session.js'
import { buildGraph } from './graph.js'
import { FEED_LIMIT, loadFollowing } from './feed.js'
import { answers, type Fetcher } from '../net/fetcher.js'
import { replyTargets } from './replyto.js'

const me = pk('1'), ana = pk('a'), bob = pk('b'), far = pk('f')
const ctx = (muted: string[] = []) => contextOf({ me, follows: new Set([ana, bob]), muted: new Set(muted), mutedWords: [], graphInfo: buildGraph(me, new Set([ana, bob]), new Map()) })
const world = (events: Event[], log: unknown[] = []): Fetcher => ({ query: async (f) => { log.push(f); return events.filter((e) => answers(f, e)).sort((a, b) => b.created_at - a.created_at).slice(0, f.limit ?? 1000) } })
const asked = ev(far, 'a question', { created_at: 50 })
const reply = (who: string, to: Event, at: number, people: string[], text = 'an answer') => ev(who, text, { created_at: at, tags: [['e', to.id, '', 'root'], ...people.map((p) => ['p', p])] })

describe('replyTargets', () => {
  it('one person named, or a note at hand, needs no question to the relays', async () => {
    const log: unknown[] = [], a = reply(ana, asked, 100, [far]), b = reply(bob, a, 110, [far, ana])
    const got = await replyTargets(world([], log), [a, b]); expect(got.get(a.id)).toEqual({ id: asked.id, author: far }); expect(got.get(b.id)).toEqual({ id: a.id, author: ana }); expect(log).toEqual([])
  })
  it('several people named: the note is asked for, once for all of them', async () => {
    const log: unknown[] = [], a = reply(ana, asked, 100, [bob, far]), b = reply(bob, asked, 110, [ana, far])
    const got = await replyTargets(world([asked], log), [a, b]); expect([got.get(a.id)!.author, got.get(b.id)!.author]).toEqual([far, far]); expect(log).toHaveLength(1)
  })
  it('a relay that fails or never answers leaves it without a name, never guessed', async () => {
    const a = reply(ana, asked, 100, [bob, far])
    expect((await replyTargets({ query: async () => { throw new Error('down') } }, [a])).get(a.id)).toEqual({ id: asked.id })
    expect((await replyTargets({ query: () => new Promise(() => {}) }, [a], [], 20)).get(a.id)).toEqual({ id: asked.id })
  })
})

describe('loadFollowing with replies', () => {
  const root = ev(ana, 'a root note', { created_at: 90 }), a = reply(ana, asked, 100, [far]), own = reply(me, asked, 120, [far], 'mine')
  it('off: only root notes; on: the replies of others too, newest first, with whom they answer, and not mine', async () => {
    const f = world([root, a, own, asked])
    expect((await loadFollowing(f, ctx())).map((j) => j.event.id)).toEqual([root.id])
    const on = await loadFollowing(f, ctx(), undefined, { replies: true }); expect(on.map((j) => j.event.id)).toEqual([a.id, root.id])
    expect(on[0]!.replyTo).toEqual({ id: asked.id, author: far }); expect(on[1]!.replyTo).toBeUndefined()
  })
  it('replies never push root notes out', async () => {
    const roots = Array.from({ length: FEED_LIMIT }, (_, i) => ev(ana, `root ${i}`, { created_at: 1000 + i })), many = Array.from({ length: 60 }, (_, i) => reply(bob, asked, 5000 + i, [far], `answer ${i}`))
    const f: Fetcher = { query: async (q) => [...roots, ...many].filter((e) => answers(q, e)) }
    const on = await loadFollowing(f, ctx(), undefined, { replies: true, reposts: true }); expect(on.filter((j) => !j.replyTo)).toHaveLength(FEED_LIMIT); expect(on.filter((j) => j.replyTo)).toHaveLength(60)
  })
  it('a reply someone also reposted is one entry, with both lines', async () => {
    const rp = ev(bob, '', { kind: 6, created_at: 300, tags: [['e', a.id], ['p', ana]] })
    const on = await loadFollowing(world([root, a, rp]), ctx(), undefined, { replies: true, reposts: true }); expect(on.filter((j) => j.event.id === a.id)).toHaveLength(1)
    expect(on[0]).toMatchObject({ repostedBy: [bob], replyTo: { id: asked.id, author: far } })
  })
  it('the filter judges a reply like any other note', async () => {
    const on = await loadFollowing(world([a]), ctx([ana]), undefined, { replies: true }); expect(on.every((j) => j.verdict.hidden)).toBe(true)
  })
})
