// @vitest-environment happy-dom
import type { Event } from 'nostr-tools'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ev, pk } from '../../core/testutil.js'
import { answers } from '../../net/fetcher.js'
import { createRescue } from './rescue.js'

const me = pk('a'), A = 'wss://a.example', B = 'wss://b.example', C = 'wss://c.example'
afterEach(() => { vi.useRealTimers() })

/** A holds 60 notes, B and C none; what is published is really kept, except by a relay in `refuses`. */
async function checked(refuses: string[] = []) {
  vi.useFakeTimers()
  const notes = Array.from({ length: 60 }, (_, i) => ev(me, `n ${i}`, { created_at: 1000 + i }))
  const held: Record<string, Event[]> = { [A]: [...notes], [B]: [], [C]: [] }, sent: [string, string][] = []
  const ctl = createRescue({
    fetcher: { query: async (f, o) => (held[o!.only![0]!] ?? []).filter((e) => answers(f, e) && (f.until === undefined || e.created_at <= f.until)) },
    publisher: { publish: async (e, rs) => { const r = rs![0]!; sent.push([r, e.content]); if (refuses.includes(r)) return { [r]: 'blocked: no' }; held[r]!.push(e); return { [r]: 'ok' } } },
    me: () => me, relays: () => [A, B, C], published: () => null, lang: () => 'en', root: document.createElement('div'), draw: () => {}, verify: () => true, nowMs: () => 0,
  })
  ctl.props().onScan(); await vi.advanceTimersByTimeAsync(100)
  const send = async () => { ctl.props().onCopy(); await vi.advanceTimersByTimeAsync(120_000) }
  const lacks = () => ctl.props().choice?.relays.map((r) => [r.relay, r.lacks, r.on])
  return { ctl, sent, send, lacks }
}

describe('your notes, safe: which relays, and in batches', () => {
  it('sends only to the picked relay, one batch at a time, newest first, and never the same note twice', async () => {
    const { ctl, sent, send, lacks } = await checked()
    expect(lacks()).toEqual([[B, 60, true], [C, 60, true]]); expect(ctl.props().choice).toMatchObject({ batch: 50, next: 100 })
    ctl.props().choice!.onRelay(C, false); ctl.props().choice!.onBatch(25); expect(ctl.props().choice!.next).toBe(25)
    await send()
    expect(sent).toHaveLength(25); expect(sent.every(([r]) => r === B)).toBe(true); expect(sent[0]![1]).toBe('n 59')
    expect(ctl.props().state.phase).toBe('copied'); expect(lacks()).toEqual([[B, 35, true], [C, 60, false]]) // it stopped, and the choice stays
    await send(); await send()
    expect(sent).toHaveLength(60); expect(new Set(sent.map(([, c]) => c)).size).toBe(60); expect(lacks()).toEqual([[C, 60, false]])
    await send(); expect(sent).toHaveLength(60) // nothing picked: nothing is sent
  })
  it('a relay that refuses ten in a row is left out of the next batch; picked again, it gets the ones it was never sent', async () => {
    const { ctl, sent, send, lacks } = await checked([B])
    await send()
    expect(sent.filter(([r]) => r === B)).toHaveLength(10); expect(lacks()).toEqual([[B, 50, false], [C, 10, true]])
    expect(ctl.props().state).toMatchObject({ phase: 'copied', missed: 50 })
    ctl.props().choice!.onRelay(B, true); ctl.props().choice!.onRelay(C, false); await send()
    expect(sent.filter(([r]) => r === B)[10]![1]).toBe('n 49')
    expect(new Set(sent.filter(([r]) => r === B).map(([, c]) => c)).size).toBe(20)
  })
})
