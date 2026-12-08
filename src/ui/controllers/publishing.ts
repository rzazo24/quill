// Publishing: signing and sending what the reader wrote or did, the extra copy to where the people it names read, the delivery checks that resend
// to relays that do not have it, and the retry button. The state these share with the rest of the page (the result card, "busy", the step the
// signer is at) stays in the app, which draws it; this reads and writes it through `state`, and the account and settings through getters.
import type { Event as NostrEvent } from 'nostr-tools'
import { COMMENT_KIND } from '../../core/thread.js'
import { inboxRelaysFor } from '../../data/outbox.js'
import type { Delivery } from '../../net/delivery.js'
import { DELAYS } from '../../net/delivery.js'
import type { Fetcher } from '../../net/fetcher.js'
import { failedRelays, type Outcome, type Publisher } from '../../net/publisher.js'
import { signAndPublish, type Published, type SignerApi, type Step } from '../../sign/pipeline.js'
import { withClientTag, type Template } from '../../sign/policy.js'
import type { KV } from '../store.js'

/** What the page shows of publishing, kept by the app. */
export interface PublishingState { result: Published | null; busy: boolean; step: Step | null; signing: AbortController | null; current: Promise<boolean> | null }

export interface PublishingDeps {
  state: PublishingState
  signer?: SignerApi
  publisher?: Publisher
  kv?: KV
  /** The app's remembering fetcher: cleared once something is published, so the next read sees it. */
  fetcher: Fetcher & { clear(): void }
  delivery: Delivery | null
  nowMs?: () => number
  me: () => string | null
  relays: () => string[]
  clientTag: () => boolean
  sendInbox: () => boolean
  /** A new attempt clears the notice on screen. */
  clearFlash: () => void
  /** Says why a signature or a send failed (or that it was cancelled). */
  onError: (e: unknown) => void
  draw: () => void
}

/** Publishing is done, for the reader, once this many of their relays took it; the slower ones finish in the background. */
export const ENOUGH_RELAYS = 3

export function createPublishing(d: PublishingDeps): { send: (template: Template, opts?: { followBase?: NostrEvent | null; me?: string; profileBase?: NostrEvent; deleteTarget?: NostrEvent }) => Promise<boolean>; retry: () => Promise<void>; tickDelivery: () => Promise<void> } {
  const s = d.state
  async function send(template: Template, opts: { followBase?: NostrEvent | null; me?: string; profileBase?: NostrEvent; deleteTarget?: NostrEvent } = {}): Promise<boolean> {
    const { signer, publisher } = d
    if (!signer || !publisher) return false
    // Still waiting for the signer to answer an earlier tap (e.g. Clave was closed): a new tap replaces it, so opening Clave and tapping again works.
    // Once the signature is made and the event is being sent, a second tap is ignored (no double posts).
    if (s.busy && s.step === 'waiting') { s.signing?.abort(); await s.current?.catch(() => {}) } else if (s.busy) return false
    s.busy = true; d.clearFlash(); s.result = null; const mine = s.signing = new AbortController(); d.draw()
    s.current = (async () => {
      try {
        // the relays still sending when enough took it answer later: their outcome replaces "still sending" on the card, if it is still this one's
        let id: string | null = null
        const early: Record<string, Outcome> = {}
        const onLate = (url: string, outcome: Outcome) => {
          const r = s.result
          if (id === null) { early[url] = outcome; return }
          if (!r || r.event.id !== id) return
          s.result = { ...r, outcomes: { ...r.outcomes, [url]: outcome } }; d.draw()
        }
        const published = await signAndPublish({ signer, publisher, kv: d.kv, now: d.nowMs, signal: mine.signal, followBase: opts.followBase, ...(opts.profileBase ? { profileBase: opts.profileBase } : {}), ...(opts.deleteTarget ? { deleteTarget: opts.deleteTarget } : {}), publish: { enough: ENOUGH_RELAYS, onLate } }, d.clientTag() ? withClientTag(template) : template, (st) => { s.step = st; d.draw() })
        s.result = { ...published, outcomes: { ...published.outcomes, ...early } }; id = published.event.id
        // replies, mentions and reactions also go where the people they name read (their relay list's "read" relays), so they reach them even if they read nowhere else.
        // In the background: those are other people's relays, often slow, and never the reason to keep the reader waiting.
        const me = d.me(), sent = s.result
        if (d.sendInbox() && me && [1, COMMENT_KIND, 7].includes(sent.event.kind)) void (async () => {
          const extra = await inboxRelaysFor(d.fetcher, sent.event, me, d.relays()).catch(() => [] as string[])
          if (!extra.length) return
          const more: Record<string, Outcome> = await publisher.publish(sent.event, extra).catch(() => ({}))
          const r = s.result
          if (r && r.event.id === sent.event.id) { s.result = { ...r, extra: Object.fromEntries(extra.map((u) => [u, more[u] ?? 'no answer from the relay'])) }; d.draw() } // kept apart: not the reader's relays, so not counted, not retried
        })()
        s.step = null; d.fetcher.clear()
        if (s.result && d.delivery) { d.delivery.track(s.result.event, s.result.outcomes); setTimeout(() => void tickDelivery(), DELAYS[0]! + 1000) }
        const shown = s.result
        if (shown && !failedRelays(shown.outcomes).length) setTimeout(() => { if (s.result?.event.id === shown.event.id && !failedRelays(s.result.outcomes).length) { s.result = null; d.draw() } }, 5000) // all went well (so far): the card goes by itself
        return true
      } catch (e) { s.step = null; if (!(mine.signal.aborted && s.signing !== mine)) d.onError(e); return false } finally { if (s.signing === mine) { s.busy = false; s.signing = null } d.draw() }
    })()
    return s.current
  }
  /** A look by the delivery checker; if the result card is still open, the relays that got the event since are shown as done (and an all-done card goes by itself). */
  async function tickDelivery(): Promise<void> {
    const delivery = d.delivery
    if (!delivery) return
    await delivery.tick().catch(() => undefined)
    const r = s.result
    if (!r) return
    const failed = failedRelays(r.outcomes)
    if (!failed.length) return
    const still = new Set(delivery.pending().find((p) => p.event.id === r.event.id)?.relays ?? [])
    const landed = failed.filter((u) => !still.has(u))
    if (!landed.length || s.result !== r) return
    const now = { ...r, outcomes: { ...r.outcomes, ...Object.fromEntries(landed.map((u) => [u, 'ok'])) } }
    s.result = now; d.draw()
    if (!failedRelays(now.outcomes).length) setTimeout(() => { if (s.result === now) { s.result = null; d.draw() } }, 5000)
  }
  async function retry(): Promise<void> {
    const publisher = d.publisher
    if (!s.result || !publisher || s.busy) return
    s.busy = true; s.step = 'sending'; d.draw()
    try { const again = await publisher.publish(s.result.event, failedRelays(s.result.outcomes)); s.result = { ...s.result!, outcomes: { ...s.result!.outcomes, ...again } } } finally { s.busy = false; s.step = null; d.draw() } // (the card as it is after the wait, as before)
  }
  return { send, retry, tickDelivery }
}
