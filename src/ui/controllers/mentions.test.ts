import { describe, expect, it } from 'vitest'
import type { Filter } from 'nostr-tools'
import { DEFAULT_SETTINGS } from '../../core/verdict.js'
import { createMentions } from './mentions.js'

const me = 'f'.repeat(64), fan = 'a'.repeat(64)
const memoryKv = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } }
const setup = (kv = memoryKv()) => {
  const asked: Filter[] = [], state = { t: 1_800_000_000_000 }
  const list = { id: '1', pubkey: fan, created_at: 1000, kind: 3, tags: [['p', me]], content: '', sig: '' }
  const fetcher = { clear: () => {}, query: async (q: Filter) => { asked.push(q); await new Promise((r) => setTimeout(r, 2)); return q.kinds?.includes(3) && !q.since ? [list] : [] } }
  const m = createMentions({ kv, fetcher, me: () => me, session: () => ({}), settings: () => DEFAULT_SETTINGS, nowMs: () => state.t, nowSec: () => Math.floor(state.t / 1000), onMentions: () => false, draw: () => {}, recountAfter: () => {},
    ctx: () => ({ me, follows: new Set(), muted: new Set(), mutedWords: [], graph: { loaded: false, distance: () => null } }) })
  return { asked, state, m, kv, whole: () => asked.filter((q) => q.kinds?.includes(3) && !q.since).length }
}

describe('looking for what is new', () => {
  it('several looks at once ask for every list only once', async () => {
    const { m, whole } = setup(); await Promise.all([m.poll(), m.poll(), m.poll()])
    expect(whole()).toBe(2) // who names me, and the newest list of each
  })
  it('the check of every follower is remembered between visits, and made again after six hours', async () => {
    const first = setup(); await first.m.poll()
    const next = setup(first.kv); await next.m.poll(); expect(next.whole()).toBe(0)
    next.state.t += 6 * 3_600_000 + 1; await next.m.poll(); expect(next.whole()).toBeGreaterThan(0)
  })
})
