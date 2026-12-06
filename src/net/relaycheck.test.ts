import { describe, expect, it } from 'vitest'
import { checkRelay, parseInfo, socketChecks } from './relaycheck.js'
import { softwareName } from '../ui/relaycheck-ui.js'

/** A relay in a box: answers the newest-note question, the reader's ids it holds, and the write test the way it is told to. */
function fakeRelay(o: { open?: boolean; newest?: number; holds?: string[]; write?: 'ok' | 'refuse' | 'mute' | 'silent' }) {
  const sent: unknown[][] = []
  class WS {
    onopen: (() => void) | null = null; onmessage: ((m: { data: string }) => void) | null = null; onerror: (() => void) | null = null; onclose: (() => void) | null = null
    constructor(_url: string) { setTimeout(() => (o.open === false ? this.onerror?.() : this.onopen?.()), 1) }
    private say(msg: unknown[]) { setTimeout(() => this.onmessage?.({ data: JSON.stringify(msg) }), 1) }
    send(raw: string) {
      const msg = JSON.parse(raw) as unknown[]; sent.push(msg)
      if (msg[0] === 'REQ' && msg[1] === 'qn') { if (o.newest !== undefined) this.say(['EVENT', 'qn', { id: 'n', created_at: o.newest }]); this.say(['EOSE', 'qn']) }
      if (msg[0] === 'REQ' && msg[1] === 'qm') { for (const id of o.holds ?? []) this.say(['EVENT', 'qm', { id }]); this.say(['EOSE', 'qm']) }
      if (msg[0] === 'EVENT') {
        const id = (msg[1] as { id: string }).id
        if (o.write === 'ok') this.say(['OK', id, true, ''])
        if (o.write === 'refuse') this.say(['OK', id, false, 'blocked: not in our web of trust'])
        if (o.write === 'mute') this.say(['OK', id, false, 'mute: no one was listening'])
      }
    }
    close() {}
  }
  return { WS: WS as unknown as typeof WebSocket, sent }
}

describe('checking a relay', () => {
  const now = () => 10_000
  it('times the connection, reads the newest note, counts the reader\'s notes it holds, and tests a write with a throwaway key', async () => {
    const r = fakeRelay({ newest: 9_940, holds: ['a', 'c'], write: 'ok' })
    const rep = await socketChecks('wss://r.example', ['a', 'b', 'c'], { WS: r.WS, nowSec: now, waitMs: 300 })
    expect(rep.openMs).not.toBeNull(); expect(rep.newestAge).toBe(60); expect(rep.holds).toEqual({ found: 2, of: 3 }); expect(rep.write).toEqual({ state: 'accepted' })
    const ev = r.sent.find((m) => m[0] === 'EVENT')![1] as { kind: number; pubkey: string; content: string }
    expect(ev.kind).toBe(20000); expect(ev.content).toBe('') // ephemeral: passed on, never stored
  })
  it('a refusal keeps its reason; khatru\'s "mute: no one was listening" counts as taken; no OK at all is silence', async () => {
    expect((await socketChecks('wss://r', [], { WS: fakeRelay({ write: 'refuse' }).WS, nowSec: now, waitMs: 300 })).write).toEqual({ state: 'refused', reason: 'blocked: not in our web of trust' })
    expect((await socketChecks('wss://r', [], { WS: fakeRelay({ write: 'mute' }).WS, nowSec: now, waitMs: 300 })).write).toEqual({ state: 'accepted' })
    expect((await socketChecks('wss://r', [], { WS: fakeRelay({ write: 'silent' }).WS, nowSec: now, waitMs: 100 })).write).toEqual({ state: 'silent' })
  })
  it('a relay that does not connect gives an empty report, and a missing NIP-11 document is just "no information"', async () => {
    const rep = await checkRelay('wss://down.example', ['a'], { WS: fakeRelay({ open: false }).WS, fetchFn: (async () => new Response('nope', { status: 404 })) as typeof fetch, waitMs: 200 })
    expect(rep).toEqual({ url: 'wss://down.example', info: null, openMs: null, newestAge: null, holds: null, write: null })
  })
  it('keeps only plain, short fields of the relay\'s own description (it is untrusted text)', () => {
    expect(parseInfo({ name: 'x'.repeat(200), software: 'https://github.com/fiatjaf/khatru', contact: 7, limitation: { auth_required: true, payment_required: 'yes', max_message_length: 512000 } }))
      .toEqual({ name: 'x'.repeat(60), software: 'https://github.com/fiatjaf/khatru', authRequired: true, maxMessage: 512000 })
    expect(parseInfo({ contact: 'mailto:op@relay.example' })).toEqual({ contact: 'op@relay.example' })
    expect(parseInfo('nope')).toBeNull()
  })
  it('names the relay software by its project, not its address', () => {
    expect(['git+https://github.com/hoytech/strfry.git', 'https://github.com/fiatjaf/khatru', 'https://gitworkshop.dev/soapbox.pub/ditto', 'nostr-rs-relay', undefined].map(softwareName)).toEqual(['strfry', 'khatru', 'ditto', 'nostr-rs-relay', undefined])
  })
})
