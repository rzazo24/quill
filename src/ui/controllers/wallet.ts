// Zaps paid with the reader's wallet (NWC): the connection string, kept ONLY on this device and per account, its test in Settings, and a zap from
// the choice of amount to the payment. The account, the relays and the language are read through getters; the app says the result and draws.
import type { Event as NostrEvent } from 'nostr-tools'
import { invoiceMatches, lnurlOf, MAX_ZAP_COMMENT, MAX_ZAP_SATS, parseNwc, payUrlOf, zapRequestTemplate, type NwcConnection } from '../../core/zapsend.js'
import { newestPerAuthor } from '../../data/lists.js'
import type { Fetcher } from '../../net/fetcher.js'
import { getJson, payInfo, zapInvoice, ZapError, type GetJson } from '../../net/lnurl.js'
import { nwcCall, type NwcMethod } from '../../net/nwc.js'
import { signOnly, type SignerApi } from '../../sign/pipeline.js'
import { t, type Key, type Lang } from '../i18n.js'
import { safeGet, safeSet, type KV } from '../store.js'
import { formatSats } from '../../core/zap.js'

export type ZapFlow = { target: NostrEvent; sats: number; comment: string; stage: 'choose' | 'working' | 'failed'; step?: 'address' | 'signing' | 'invoice' | 'paying'; error?: string }

export interface WalletDeps {
  kv?: KV
  zapNet?: { getJson: GetJson; nwc: (c: NwcConnection, method: NwcMethod, params?: Record<string, unknown>) => Promise<Record<string, unknown>> }
  signer?: SignerApi
  fetcher: Fetcher
  me: () => string | null
  relays: () => string[]
  lang: () => Lang
  nowSec: () => number
  /** The name to say who was zapped. */
  nameOf: (pubkey: string) => string
  say: (kind: 'info' | 'error', text: string) => void
  draw: () => void
  /** A moment after a zap: its receipt should be on the relays, so the note's zaps are asked for again. */
  afterZap: (noteId: string) => void
}

export function createWallet(d: WalletDeps) {
  const kv = d.kv
  const zapNet = d.zapNet ?? { getJson, nwc: (c: NwcConnection, m: NwcMethod, params?: Record<string, unknown>) => nwcCall(c, m, params) }
  const nwcKey = () => `nwc:${d.me()}`
  const nwcOf = (): NwcConnection | null => (d.me() ? parseNwc(safeGet(kv, nwcKey()) ?? '') : null)
  // `nwcState` is what Settings shows of a test
  let nwcState: { testing: true } | { balance: number | null } | { error: string } | null = null
  let nwcError: string | null = null
  let zapFlow: ZapFlow | null = null
  function saveNwc(text: string): void {
    const c = parseNwc(text)
    if (!c) { nwcError = t(d.lang(), 'nwcInvalid'); d.draw(); return }
    safeSet(kv, nwcKey(), text.trim()); nwcError = null; nwcState = null; void testNwc()
  }
  function removeNwc(): void { safeSet(kv, nwcKey(), null); nwcState = null; nwcError = null; d.draw() }
  async function testNwc(): Promise<void> {
    const c = nwcOf(); if (!c) return
    nwcState = { testing: true }; d.draw()
    try { const r = await zapNet.nwc(c, 'get_balance'); const msats = Number(r.balance); nwcState = { balance: Number.isFinite(msats) ? Math.floor(msats / 1000) : null } } catch (e) { nwcState = { error: e instanceof Error ? e.message : String(e) } }
    d.draw()
  }
  function startZap(target: NostrEvent): void { zapFlow = { target, sats: Number(safeGet(kv, 'zapAmount')) || 21, comment: '', stage: 'choose' }; d.draw() }
  async function confirmZap(): Promise<void> {
    const f = zapFlow, c = nwcOf(), signer = d.signer, me = d.me()
    if (!f || f.stage === 'working' || !c || !signer || !me) return
    if (!Number.isInteger(f.sats) || f.sats < 1 || f.sats > MAX_ZAP_SATS) { zapFlow = { ...f, stage: 'failed', error: t(d.lang(), 'zapAmountBad', { max: MAX_ZAP_SATS }) }; d.draw(); return }
    const step = (st: NonNullable<ZapFlow['step']>) => { if (zapFlow === f || zapFlow?.target === f.target) { zapFlow = { ...f, stage: 'working', step: st }; d.draw() } }
    const who = me
    try {
      step('address')
      const meta = newestPerAuthor((await d.fetcher.query({ kinds: [0], authors: [f.target.pubkey], limit: 5 })).filter((e) => e.pubkey === f.target.pubkey)).get(f.target.pubkey)
      let profile: Record<string, unknown> = {}
      try { profile = JSON.parse(meta?.content ?? '{}') as Record<string, unknown> } catch { /* no profile: no address */ }
      const url = payUrlOf(profile)
      if (!url) throw new ZapError('no-address')
      const info = await payInfo(url, zapNet.getJson), lnurl = lnurlOf(url)
      step('signing')
      let request: NostrEvent
      try { request = await signOnly({ signer, kv }, zapRequestTemplate({ recipient: f.target.pubkey, noteId: f.target.id, sats: f.sats, relays: d.relays(), lnurl, comment: f.comment, createdAt: d.nowSec() })) } catch (e) { throw new ZapError('signer', e instanceof Error ? e.message : String(e)) }
      step('invoice')
      const pr = await zapInvoice(info, f.sats, request, lnurl, zapNet.getJson)
      if (!invoiceMatches(pr, f.sats)) throw new ZapError('invoice')
      step('paying')
      try { await zapNet.nwc(c, 'pay_invoice', { invoice: pr }) } catch (e) { throw new ZapError('wallet', e instanceof Error ? e.message : String(e)) }
      if (d.me() !== who) return
      safeSet(kv, 'zapAmount', String(f.sats))
      zapFlow = null; d.say('info', t(d.lang(), 'zapSent', { sats: formatSats(f.sats, d.lang()), who: d.nameOf(f.target.pubkey) })); d.draw()
      // the receipt is published by the recipient's server a moment later: look again then
      setTimeout(() => d.afterZap(f.target.id), 4000)
    } catch (e) {
      if (d.me() !== who) return
      const z = e instanceof ZapError ? e : new ZapError('server', e instanceof Error ? e.message : String(e))
      zapFlow = { ...f, stage: 'failed', error: t(d.lang(), `zapErr_${z.code.replace(/-/g, '_')}` as Key, { detail: z.message === z.code ? '' : z.message }) }
      d.draw()
    }
  }
  return {
    get zapFlow() { return zapFlow }, get nwcState() { return nwcState }, get nwcError() { return nwcError },
    nwcOf, saveNwc, removeNwc, testNwc, startZap, confirmZap,
    // the zap panel's own controls
    zapPick: (n: number) => { if (zapFlow) { zapFlow = { ...zapFlow, sats: n, stage: 'choose' }; d.draw() } }, zapCustom: (n: number) => { if (zapFlow) zapFlow = { ...zapFlow, sats: n } }, zapComment: (x: string) => { if (zapFlow) zapFlow = { ...zapFlow, comment: x.slice(0, MAX_ZAP_COMMENT) } },
    cancelZap: () => { if (zapFlow?.stage !== 'working') { zapFlow = null; d.draw() } },
    /** Switching account: no zap in progress, no wallet test shown. */
    reset: () => { zapFlow = null; nwcState = null; nwcError = null },
  }
}
