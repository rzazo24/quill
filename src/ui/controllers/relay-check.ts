// "Check my relays" (Settings › Relays): run on demand, never by itself. Its state (the reports, what is being sent, the relay whose removal waits
// for a yes) and its actions; the page itself is ui/relaycheck-ui.ts. It reads the account and the relay list through getters, so a sign-out or a
// new list in the middle of a check is seen.
import type { Event as NostrEvent } from 'nostr-tools'
import { copyNotes } from '../../data/rescue.js'
import type { Fetcher } from '../../net/fetcher.js'
import type { Publisher } from '../../net/publisher.js'
import type { RelayReport } from '../../net/relaycheck.js'
import type { RelayCheckProps } from '../relaycheck-ui.js'

export interface RelayCheckDeps {
  fetcher: Fetcher
  publisher?: Publisher
  checkRelay?: (url: string, mine: string[]) => Promise<RelayReport>
  me: () => string | null
  relays: () => string[]
  draw: () => void
  /** Takes a relay out of the reader's list (the app stores the new list and reads everything again). */
  remove: (url: string) => void
}

export function createRelayCheck(d: RelayCheckDeps): { props: () => Pick<RelayCheckProps, 'reports' | 'asked' | 'onRun' | 'onSendMissing' | 'onRemove' | 'asking' | 'onAskRemove' | 'onCancelRemove' | 'sending'> } {
  let relayReports: Map<string, RelayReport | 'checking'> | undefined, relayAsked = 0, relayMine: NostrEvent[] = []
  const relaySending = new Map<string, { state: 'sending' } | { state: 'done'; ok: number; of: number }>()
  let relayRemoveAsk: string | null = null // the relay whose removal waits for a yes
  async function runRelayCheck(): Promise<void> {
    const me = d.me()
    if (!d.checkRelay || !me) return
    const list = [...d.relays()], check = d.checkRelay
    relayReports = new Map(list.map((u) => [u, 'checking' as const])); d.draw()
    let mine: string[] = []
    relaySending.clear()
    try { relayMine = (await d.fetcher.query({ authors: [me], kinds: [1], limit: 50 })).sort((a, b) => b.created_at - a.created_at).slice(0, 50); mine = relayMine.map((e) => e.id) } catch { relayMine = []; mine = [] }
    relayAsked = mine.length
    const reports = relayReports
    await Promise.all(list.map(async (u) => {
      let rep: RelayReport
      try { rep = await check(u, mine) } catch { rep = { url: u, openMs: null, info: null, newestAge: null, holds: null, write: null } }
      if (relayReports === reports) { reports.set(u, rep); d.draw() }
    }))
  }
  /** The reader's notes a relay lacks, sent to it as they are (already signed: nothing new is signed); then that relay is checked again. */
  async function sendMissing(url: string): Promise<void> {
    const rep = relayReports?.get(url), publisher = d.publisher
    if (!publisher || !d.me() || !rep || rep === 'checking' || relaySending.get(url)?.state === 'sending') return
    const held = new Set(rep.held ?? []), missing = relayMine.filter((e) => !held.has(e.id))
    if (!missing.length) return
    relaySending.set(url, { state: 'sending' }); d.draw()
    let ok = 0
    try { ok = (await copyNotes(publisher, new Map([[url, missing]])))[0]?.ok ?? 0 } catch { ok = 0 }
    relaySending.set(url, { state: 'done', ok, of: missing.length }); d.draw()
    if (d.checkRelay && relayReports) { const again = await d.checkRelay(url, relayMine.map((e) => e.id)).catch(() => null); if (again && relayReports) { relayReports.set(url, again); d.draw() } }
  }
  return {
    props: () => ({ reports: relayReports, asked: relayAsked, onRun: () => void runRelayCheck(), ...(d.publisher ? { onSendMissing: (u: string) => void sendMissing(u) } : {}), onRemove: (u: string) => { relayRemoveAsk = null; d.remove(u) }, asking: relayRemoveAsk, onAskRemove: (u: string) => { relayRemoveAsk = u; d.draw() }, onCancelRemove: () => { relayRemoveAsk = null; d.draw() }, sending: relaySending }),
  }
}
