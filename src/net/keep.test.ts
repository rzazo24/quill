import { describe, expect, it } from 'vitest'
import type { Event, Filter } from 'nostr-tools'
import { markPartial, type Fetcher } from './fetcher.js'
import { ABSENT_MS, FRESH_MS, FULL_MS, keeping, type KeepStore, type Kept } from './keep.js'

const key = (c: string) => c.repeat(64), me = key('f'), a = key('a'), b = key('b')
const list = (pubkey: string, created_at: number, id = 'x'): Event => ({ id: id + created_at, pubkey, created_at, kind: 3, tags: [], content: '', sig: '' })
const memory = () => {
  const rows = new Map<string, Kept>()
  const store: KeepStore = {
    get: async (kind, keys) => new Map(keys.flatMap((k) => { const v = rows.get(`${kind}:${k}`); return v ? [[k, v] as const] : [] })),
    put: async (kind, entries) => { for (const [k, v] of entries) rows.set(`${kind}:${k}`, v) },
    clear: async () => { rows.clear() },
  }
  return { rows, store }
}
const setup = () => {
  const world: Event[] = [], asked: Filter[] = [], { rows, store } = memory()
  const state = { t: 1_800_000_000_000, partial: false, down: false }
  const f: Fetcher = { query: async (q) => { asked.push(q); const r = state.down ? [] : world.filter((e) => q.authors!.includes(e.pubkey) && e.created_at >= (q.since ?? 0)); return state.partial || state.down ? markPartial(r) : r } }
  return { world, asked, rows, state, k: keeping(f, store, () => me, () => state.t, () => 0) }
}
const settle = () => new Promise((r) => setTimeout(r, 5))

describe('keeping', () => {
  it('asks once, then serves what it kept without asking', async () => {
    const { world, asked, k } = setup(); world.push(list(a, 100))
    expect((await k.newest!(3, [a])).events).toHaveLength(1)
    expect((await k.newest!(3, [a])).events[0]!.created_at).toBe(100); await settle()
    expect(asked).toHaveLength(1)
  })
  it('later shows the kept one at once and asks only for what changed, for the next time', async () => {
    const { world, asked, state, k } = setup(); world.push(list(a, 100)); await k.newest!(3, [a])
    const newer = Math.floor(state.t / 1000) + 10; world.push(list(a, newer)); state.t += FRESH_MS + 1
    expect((await k.newest!(3, [a])).events[0]!.created_at).toBe(100); await settle()
    expect(asked).toHaveLength(2); expect(asked[1]!.since).toBeGreaterThan(0)
    expect((await k.newest!(3, [a])).events[0]!.created_at).toBe(newer)
  })
  it('asks for the whole thing again after a while, and never goes back to an older one', async () => {
    const { world, asked, state, k } = setup(); world.push(list(a, 200)); await k.newest!(3, [a])
    world.splice(0, 1, list(a, 100)); state.t += FULL_MS + 1
    await k.newest!(3, [a]); await settle()
    expect(asked[1]!.since).toBeUndefined()
    expect((await k.newest!(3, [a])).events[0]!.created_at).toBe(200)
  })
  it('remembers for a day that the relays have none, but only if enough of them answered', async () => {
    const { asked, state, k } = setup(); state.down = true
    await k.newest!(3, [b]); state.down = false
    expect((await k.newest!(3, [b])).absent.has(b)).toBe(false); expect(asked).toHaveLength(2)
    expect((await k.newest!(3, [b])).absent.has(b)).toBe(true); expect(asked).toHaveLength(2)
    state.t += ABSENT_MS + 1; await k.newest!(3, [b]); expect(asked).toHaveLength(3)
  })
  it('without connection keeps what it had, and does not count it as checked', async () => {
    const { world, asked, state, k } = setup(); world.push(list(a, 100)); await k.newest!(3, [a])
    state.t += FRESH_MS + 1; state.down = true
    expect((await k.newest!(3, [a])).events).toHaveLength(1); await settle(); state.down = false
    expect((await k.newest!(3, [a])).events).toHaveLength(1); await settle(); expect(asked).toHaveLength(3)
  })
  it('asks for the whole thing next time when the first answer was partial', async () => {
    const { world, asked, state, k } = setup(); world.push(list(a, 100)); state.partial = true; await k.newest!(3, [a]); state.partial = false
    await k.newest!(3, [a]); await settle(); expect(asked[1]!.since).toBeUndefined(); expect(asked).toHaveLength(2)
    await k.newest!(3, [a]); await settle(); expect(asked).toHaveLength(2)
  })
  it("never keeps the reader's own", async () => {
    const { world, asked, rows, k } = setup(); world.push(list(me, 100)); await k.newest!(3, [me, a]); await k.newest!(3, [me, a]); await k.remember!(3, [list(me, 5)])
    expect([...rows.keys()].some((x) => x.includes(me))).toBe(false); expect(asked.filter((q) => q.authors!.includes(me))).toHaveLength(2)
  })
  it('keeps nothing that arrives after signing out', async () => {
    const { world, rows, k } = setup(); world.push(list(a, 100))
    const p = k.newest!(3, [a]); await k.forget(); await p; expect(rows.size).toBe(0)
  })
  it('works when the storage fails, and without one', async () => {
    const bad: KeepStore = { get: async () => { throw new Error('no') }, put: async () => { throw new Error('no') }, clear: async () => { throw new Error('no') } }
    const f: Fetcher = { query: async () => [list(a, 1)] }
    const k = keeping(f, bad, () => me); expect((await k.newest!(3, [a])).events).toHaveLength(1); await k.forget()
    expect(keeping(f, undefined, () => me).newest).toBeUndefined()
  })
})
