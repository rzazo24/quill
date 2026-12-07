// The "Check my relays" page (Settings › Relays): one card per relay of the reader's list, and a line on top that sums them up.
import type { RelayReport } from '../net/relaycheck.js'
import { h } from './dom.js'
import { ago, t, type Lang } from './i18n.js'

/** Newer than this and a relay still seems to be storing (the busiest see a note every few seconds; a quiet one may wait a few hours). */
export const STALE_SECONDS = 6 * 3600

export interface RelayCheckProps {
  lang: Lang
  relays: string[]
  /** undefined: never run; per relay, 'checking' until its report is in */
  reports: Map<string, RelayReport | 'checking'> | undefined
  /** how many of the reader's notes were asked for (0: none found, the "holds" line is left out) */
  asked: number
  nowMs: number
  onRun: () => void
  /** Sends a relay the reader's notes it lacks (absent: no signer-free copy possible, the button is left out) */
  onSendMissing?: (url: string) => void
  /** Takes a relay out of the reader's list (absent for the last one). It asks first: `asking` is the relay whose removal waits for a yes */
  onRemove?: (url: string) => void
  asking?: string | null
  onAskRemove?: (url: string) => void
  onCancelRemove?: () => void
  /** per relay, how sending its missing notes went */
  sending?: Map<string, { state: 'sending' } | { state: 'done'; ok: number; of: number }>
  back: HTMLElement
}

/** "git+https://github.com/hoytech/strfry.git" → "strfry": the name, not the address it is kept at. */
export const softwareName = (s: string | undefined): string | undefined => {
  if (!s) return undefined
  const last = s.replace(/[?#].*$/, '').replace(/\/+$/, '').split('/').pop() ?? s
  return last.replace(/\.git$/, '') || s
}
const host = (url: string) => url.replace(/^wss:\/\//, '')
const short = (s: string, max = 90) => (s.length > max ? s.slice(0, max - 1) + '…' : s)

/** A relay with something to look at: does not answer, refuses writes, stopped storing, or lacks some of the reader's notes. */
export function problems(r: RelayReport): string[] {
  const out: string[] = []
  if (r.openMs === null) return ['down']
  if (r.write?.state === 'refused') out.push('refused')
  if (r.write?.state === 'silent') out.push('silent')
  if (r.newestAge !== null && r.newestAge > STALE_SECONDS) out.push('stale')
  if (r.holds && r.holds.found < r.holds.of) out.push('missing')
  return out
}

function card(p: RelayCheckProps, url: string): HTMLElement {
  const r = p.reports?.get(url), L = p.lang
  if (!r || r === 'checking') return h('li', { class: 'relay-check card' }, h('h3', {}, host(url)), h('p', { class: 'status loading', role: 'status' }, h('span', {}, t(L, 'rcChecking'))))
  if (r.openMs === null) return h('li', { class: 'relay-check card bad' }, h('h3', {}, host(url)), h('p', { class: 'bad-line' }, t(L, 'rcDown')),
    p.onRemove && p.relays.length > 1 ? (p.asking === url
      // a relay down for a moment is easy to lose with a stray tap: it asks first, like deleting a note or sharing one
      ? h('div', { class: 'confirm-remove', role: 'alertdialog', 'aria-label': t(L, 'rcRemove') }, h('p', {}, t(L, 'rcRemoveAsk', { relay: host(url) })),
        h('p', { class: 'buttons' }, h('button', { type: 'button', class: 'danger', onClick: () => p.onRemove!(url) }, t(L, 'rcRemoveYes')), ' ', h('button', { type: 'button', onClick: () => p.onCancelRemove?.() }, t(L, 'cancel'))))
      : h('p', {}, h('button', { type: 'button', class: 'link', onClick: () => p.onAskRemove?.(url) }, t(L, 'rcRemove')))) : null)
  const line = (ok: boolean | null, text: string) => h('li', { class: ok === null ? 'meta' : ok ? 'good-line' : 'bad-line' }, text)
  const w = r.write
  const lines = [
    line(true, t(L, 'rcAnswers', { ms: r.openMs })),
    w ? line(w.state === 'accepted', w.state === 'accepted' ? t(L, 'rcWriteOk') : w.state === 'refused' ? t(L, 'rcWriteRefused', { reason: short(w.reason) || '—' }) : t(L, 'rcWriteSilent')) : null,
    r.newestAge === null ? line(null, t(L, 'rcNoNewest')) : line(r.newestAge <= STALE_SECONDS, t(L, 'rcNewest', { when: ago(L, Math.floor(p.nowMs / 1000) - r.newestAge, p.nowMs) })),
    r.holds ? line(r.holds.found === r.holds.of, t(L, 'rcHolds', { found: r.holds.found, of: r.holds.of })) : p.asked ? line(null, t(L, 'rcHoldsUnknown')) : null,
  ]
  const i = r.info
  const about = i ? [i.name, [softwareName(i.software), i.version].filter(Boolean).join(' '), i.contact].filter((x): x is string => !!x).map((x) => short(x, 80)).join(' · ') : ''
  const flags = i ? [i.authRequired ? t(L, 'rcAuth') : '', i.paymentRequired ? t(L, 'rcPaid') : '', i.restrictedWrites ? t(L, 'rcRestricted') : ''].filter(Boolean) : []
  return h('li', { class: problems(r).length ? 'relay-check card warn' : 'relay-check card' }, h('h3', {}, host(url)),
    about ? h('p', { class: 'meta' }, about) : h('p', { class: 'meta' }, t(L, 'rcNoInfo')),
    flags.length ? h('p', { class: 'meta rc-flags' }, flags.join(' · ')) : null,
    h('ul', { class: 'rc-lines' }, ...lines.filter((x) => x !== null)), fix(p, url, r))
}

/** Under a relay that lacks some of the reader's notes: send them (they are already signed, nothing new is signed), and how it went. */
function fix(p: RelayCheckProps, url: string, r: RelayReport): HTMLElement | null {
  const s = p.sending?.get(url), L = p.lang
  if (s?.state === 'sending') return h('p', { class: 'status loading', role: 'status' }, h('span', {}, t(L, 'rcSending')))
  if (s?.state === 'done') return h('p', { class: s.ok === s.of ? 'good-line' : 'bad-line', role: 'status' }, t(L, 'rcSent', { ok: s.ok, of: s.of }))
  if (!p.onSendMissing || !r.holds || r.holds.found >= r.holds.of) return null
  if (r.write && r.write.state !== 'accepted') return null // it refused the write test, or never answered it: sending notes would fail the same way
  return h('p', {}, h('button', { type: 'button', onClick: () => p.onSendMissing!(url) }, t(L, 'rcSendMissing', { n: r.holds.of - r.holds.found })))
}

export function renderRelayCheck(p: RelayCheckProps): HTMLElement {
  const L = p.lang, running = !!p.reports && [...p.reports.values()].some((r) => r === 'checking')
  const done = p.reports ? p.relays.map((u) => p.reports!.get(u)).filter((r): r is RelayReport => !!r && r !== 'checking') : []
  const summary = p.reports && !running ? h('p', { class: 'rc-summary', role: 'status' }, [
    t(L, 'rcSummary', { n: p.relays.length, up: done.filter((r) => r.openMs !== null).length, writes: done.filter((r) => r.write?.state === 'accepted').length }),
    done.some((r) => problems(r).length) ? t(L, 'rcSummaryWarn', { n: done.filter((r) => problems(r).length).length }) : t(L, 'rcSummaryOk'),
  ].join(' ')) : null
  return h('section', { class: 'stack relay-check-page' }, p.back,
    h('div', { class: 'card' }, h('h2', {}, t(L, 'rcTitle')), h('p', { class: 'meta' }, t(L, 'rcHelp')),
      h('p', {}, h('button', { type: 'button', class: 'primary', ...(running ? { disabled: true } : {}), onClick: p.onRun }, t(L, p.reports ? 'rcRunAgain' : 'rcRun'))), summary),
    p.reports ? h('ul', { class: 'relay-checks' }, ...p.relays.map((u) => card(p, u))) : null)
}
