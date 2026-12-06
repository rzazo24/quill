// "Check my relays" (Settings): for each relay of the reader's list, what it says about itself (NIP-11), how fast it answers, whether it takes a
// write right now, how fresh its newest note is and how many of the reader's own recent notes it holds. Everything is asked from the browser;
// the write test is an ephemeral event (never stored) signed by a key made for that one test and thrown away, never the reader's.
import { finalizeEvent, generateSecretKey } from 'nostr-tools'

export interface RelayInfo {
  name?: string; software?: string; version?: string; contact?: string
  authRequired?: boolean; paymentRequired?: boolean; restrictedWrites?: boolean; maxMessage?: number
}
export type WriteTest = { state: 'accepted' } | { state: 'refused'; reason: string } | { state: 'silent' }
export interface RelayReport {
  url: string
  /** null: the relay did not answer the connection at all */
  openMs: number | null
  info: RelayInfo | null
  /** age in seconds of the newest note it returned (null: it returned none) */
  newestAge: number | null
  /** of the reader's recent notes asked for, how many it holds (null: not asked, or no answer) */
  holds: { found: number; of: number } | null
  /** which of them (so the missing ones can be sent to it) */
  held?: string[]
  write: WriteTest | null
}

const text = (v: unknown, max = 120): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined)
const flag = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined)

/** Reads a relay's NIP-11 document (its https address, with the Nostr accept header). Only plain fields are kept, cut short: it is untrusted text. */
export function parseInfo(raw: unknown): RelayInfo | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>, lim = (o.limitation && typeof o.limitation === 'object' ? o.limitation : {}) as Record<string, unknown>
  const info: RelayInfo = {}
  const set = <K extends keyof RelayInfo>(k: K, v: RelayInfo[K] | undefined) => { if (v !== undefined) info[k] = v }
  set('name', text(o.name, 60)); set('software', text(o.software)); set('version', text(o.version, 40)); set('contact', text(typeof o.contact === 'string' ? o.contact.replace(/^mailto:/i, '') : o.contact, 80))
  set('authRequired', flag(lim.auth_required)); set('paymentRequired', flag(lim.payment_required)); set('restrictedWrites', flag(lim.restricted_writes))
  if (typeof lim.max_message_length === 'number' && lim.max_message_length > 0) info.maxMessage = Math.floor(lim.max_message_length)
  return info
}

export async function fetchInfo(url: string, fetchFn: typeof fetch = fetch, timeoutMs = 6000): Promise<RelayInfo | null> {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const res = await fetchFn(url.replace(/^wss:/, 'https:'), { headers: { Accept: 'application/nostr+json' }, signal: ctl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
    if (!res.ok) return null
    return parseInfo(await res.json())
  } catch { return null } finally { clearTimeout(timer) }
}

/** One connection: open (timed), newest note, the reader's notes by id, then the throwaway write. Each step has its own wait; a relay that goes
 *  quiet only leaves the rest of its report empty. */
export function socketChecks(url: string, mine: string[], opts: { WS?: typeof WebSocket; nowSec?: () => number; waitMs?: number } = {}): Promise<Omit<RelayReport, 'url' | 'info'>> {
  const WS = opts.WS ?? WebSocket, now = opts.nowSec ?? (() => Math.floor(Date.now() / 1000)), wait = opts.waitMs ?? 8000
  const report: Omit<RelayReport, 'url' | 'info'> = { openMs: null, newestAge: null, holds: null, write: null }
  return new Promise((resolve) => {
    let ws: WebSocket | undefined, done = false, step: ReturnType<typeof setTimeout> | undefined
    const started = Date.now(), found = new Set<string>()
    const finish = () => { if (done) return; done = true; clearTimeout(step); try { ws?.close() } catch { /* closed */ } resolve(report) }
    const send = (msg: unknown[]) => { try { ws?.send(JSON.stringify(msg)) } catch { finish() } }
    const testEvent = finalizeEvent({ kind: 20000, created_at: now(), tags: [['t', 'quill-relay-check']], content: '' }, generateSecretKey())
    const writeTest = () => { report.write = { state: 'silent' }; send(['EVENT', testEvent]); clearTimeout(step); step = setTimeout(finish, wait) }
    const askMine = () => {
      if (!mine.length) return writeTest()
      report.holds = { found: 0, of: mine.length }
      send(['REQ', 'qm', { ids: mine, limit: mine.length }]); clearTimeout(step); step = setTimeout(() => { report.holds = null; writeTest() }, wait)
    }
    step = setTimeout(finish, wait)
    try { ws = new WS(url) } catch { return finish() }
    ws.onerror = () => finish(); ws.onclose = () => finish()
    ws.onopen = () => { report.openMs = Date.now() - started; send(['REQ', 'qn', { kinds: [1], limit: 1 }]); clearTimeout(step); step = setTimeout(askMine, wait) }
    ws.onmessage = (m: MessageEvent) => {
      let msg: unknown
      try { msg = JSON.parse(String(m.data)) } catch { return }
      if (!Array.isArray(msg)) return
      const [type, sub] = msg as [unknown, unknown]
      if (type === 'EVENT' && sub === 'qn') { const e = msg[2] as { created_at?: unknown }; if (typeof e?.created_at === 'number') report.newestAge = Math.max(0, now() - e.created_at) }
      else if (type === 'EVENT' && sub === 'qm') { const id = (msg[2] as { id?: unknown })?.id; if (typeof id === 'string' && mine.includes(id)) { found.add(id); report.holds = { found: found.size, of: mine.length }; report.held = [...found] } }
      else if ((type === 'EOSE' || type === 'CLOSED') && sub === 'qn') { send(['CLOSE', 'qn']); askMine() }
      else if ((type === 'EOSE' || type === 'CLOSED') && sub === 'qm') { if (type === 'CLOSED') report.holds = null; send(['CLOSE', 'qm']); writeTest() }
      else if (type === 'OK' && sub === testEvent.id) {
        const ok = msg[2] === true, reason = typeof msg[3] === 'string' ? msg[3].slice(0, 160) : ''
        // khatru and others answer an ephemeral event nobody listens to with "mute: no one was listening": it was taken, just not passed on
        report.write = ok || /^mute:/.test(reason) ? { state: 'accepted' } : { state: 'refused', reason }
        finish()
      }
    }
  })
}

export async function checkRelay(url: string, mine: string[], opts: { WS?: typeof WebSocket; fetchFn?: typeof fetch; nowSec?: () => number; waitMs?: number } = {}): Promise<RelayReport> {
  const [info, sock] = await Promise.all([fetchInfo(url, opts.fetchFn), socketChecks(url, mine, opts)])
  return { url, info, ...sock }
}
