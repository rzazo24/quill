// "Your notes, safe" (Settings): the check of which relays hold the reader's notes, the copy to the ones that lack them, the file, and a saved file
// sent back. Its state and actions; the card is renderRescue in ui/render.ts. It reads the account, the relay lists and the language through getters.
import type { Event as NostrEvent } from 'nostr-tools'
import { afterBatch, backupFile, checkHeld, collectBackup, copyNotes, coverage, missedEvents, nextBatch, readBackup, scanNotes, snapshots, type CopyResult, type Scan } from '../../data/rescue.js'
import type { Fetcher } from '../../net/fetcher.js'
import type { Publisher } from '../../net/publisher.js'
import { t, type Lang } from '../i18n.js'
import type { RescueChoice, RescueProps, RescueState, ScannedState } from '../render.js'

export interface RescueDeps {
  /** The raw fetcher, never the remembered answers: this is about what the relays hold NOW. */
  fetcher: Fetcher
  publisher?: Publisher
  me: () => string | null
  relays: () => string[]
  /** The relay list the reader published (undefined: not read yet; null: none). */
  published: () => string[] | null | undefined
  lang: () => Lang
  /** Where the card is: while checking or copying, its counter is updated in place. */
  root: HTMLElement
  draw: () => void
  verify: (e: NostrEvent) => boolean
  saveFile?: (name: string, text: string) => void | Promise<void>
  nowMs: () => number
}

/** Notes per relay in one go; 0: all of them. */
export const BATCHES = [25, 50, 100, 0]

export function createRescue(d: RescueDeps): { props: () => RescueProps; reset: () => void } {
  let rescueMissed: NostrEvent[] = [] // what the copies since the last check, or the last restore, could not land, for the file that feeds it back in
  let missedAt = new Map<string, NostrEvent>() // the same, by relay and note: a later batch may land what an earlier one did not get to send
  let rescueScan: Scan | null = null // the last check, brought up to date after each batch
  let fromFile = false // what waits to be sent comes from a file, not from the check
  let off = new Set<string>(), batch = BATCHES[1]! // the relays the reader left out, and how many notes each relay gets at a time (0: all)
  let restoreNote = '' // what the last restored file held (how many events, how many left out)
  let rescue: RescueState = { phase: 'idle' }, rescueLacking: Map<string, NostrEvent[]> | null = null, rescueSaving: boolean | 'failed' | 'done' = false, rescueSaved = 0

  /** Where to look for the reader's notes: their relays, and those of the relay list they published (a few at most). */
  const rescueRelays = () => [...new Set([...d.relays(), ...(d.published() ?? [])])].slice(0, 10)
  /** While checking or copying, only the counter changes: its text is updated in place (drawing the whole page several times a second moves it under the reader's finger). */
  function rescueProgress(next: RescueState): void {
    rescue = next
    const el = d.root.querySelector('section.rescue .rescue-progress span')
    if (el && (next.phase === 'scanning' || next.phase === 'copying')) el.textContent = t(d.lang(), next.phase === 'scanning' ? 'rescueScanning' : 'rescueCopying', { done: next.done, of: next.of })
    else d.draw()
  }
  const busy = () => rescue.phase === 'scanning' || rescue.phase === 'copying'
  function scanned(scan: Scan): ScannedState {
    const cov = coverage(scan, d.relays())
    return { phase: 'scanned', total: cov.total, single: cov.single, missing: cov.missing, perRelay: scan.perRelay.map((r) => ({ ...r })) }
  }
  async function scanRescue(): Promise<void> {
    const me = d.me()
    if (!me || busy()) return
    const who = me, list = rescueRelays()
    rescue = { phase: 'scanning', done: 0, of: list.length }; d.draw()
    try {
      const scan = await scanNotes(d.fetcher, who, list, (done) => { if (d.me() === who && rescue.phase === 'scanning') rescueProgress({ ...rescue, done }) }) // never the remembered answers: this is about what the relays hold NOW
      if (d.me() !== who) return
      rescueScan = scan; fromFile = false; rescueLacking = coverage(scan, d.relays()).lacking
      off = new Set(); missedAt = new Map(); rescueMissed = []
      rescue = scanned(scan)
    } catch { rescue = { phase: 'idle' } }
    d.draw()
  }
  /** One batch: the picked relays get their next notes, then it stops and says what happened; the rest waits for another tap. */
  async function copyRescue(): Promise<void> {
    const me = d.me(), publisher = d.publisher, scan = rescueScan, lacking = rescueLacking
    if (!me || !publisher || !lacking || (rescue.phase !== 'scanned' && rescue.phase !== 'loaded' && rescue.phase !== 'copied')) return
    const who = me, going = nextBatch(lacking, (r) => !off.has(r), batch)
    if (!going.size) return
    rescue = { phase: 'copying', done: 0, of: [...going.values()].reduce((n, l) => n + l.length, 0), ...(scan ? { from: scanned(scan) } : {}) }; d.draw()
    const results = await copyNotes(publisher, going, (done, of) => { if (d.me() === who && rescue.phase === 'copying') rescueProgress({ ...rescue, done, of }) })
    if (d.me() !== who) return
    const checked = await finishCopy(who, going, results, fromFile ? snapshots([...new Map([...going.values()].flat().map((e) => [e.id, e])).values()]) : undefined)
    if (!checked) return
    rescueLacking = afterBatch(scan, lacking, going, checked)
    for (const r of checked) if (r.untried) off.add(r.relay) // it refused too many in a row: the next batch leaves it out unless the reader picks it again
    d.draw()
  }
  /** A file saved here (or any JSON list of events): this account's signed events are ready to go back, unchanged, to the relays the reader picks. */
  async function restoreRescue(file: File): Promise<void> {
    const me = d.me(), publisher = d.publisher
    if (!me || !publisher || busy()) return
    const who = me
    let text = ''
    try { text = await file.text() } catch { text = '' }
    if (d.me() !== who || busy()) return // something else began while the file was read
    const { events, skipped } = readBackup(text, who, d.verify)
    if (!events.length) { restoreNote = t(d.lang(), 'rescueRestoreNone'); return d.draw() }
    restoreNote = [t(d.lang(), 'rescueRestoreRead', { n: events.length }), skipped ? t(d.lang(), 'rescueRestoreSkipped', { n: skipped }) : ''].filter(Boolean).join(' · ')
    rescueLacking = new Map(rescueRelays().map((r) => [r, events])); rescueScan = null; fromFile = true
    off = new Set(); missedAt = new Map(); rescueMissed = []
    rescue = { phase: 'loaded' }; d.draw()
  }
  /** After sending: ask each relay what it really kept (an "ok" is not a copy), then show it, with what did not land ready to download. */
  async function finishCopy(who: string, sent: Map<string, NostrEvent[]>, results: CopyResult[], snaps?: { kind: number; at: number }[]): Promise<CopyResult[] | null> {
    if (rescue.phase === 'copying') { rescue = { ...rescue, checking: true }; d.draw() }
    const checked = await checkHeld(d.fetcher, sent, results)
    if (d.me() !== who) return null
    for (const [relay, list] of sent) for (const e of list) missedAt.delete(`${relay} ${e.id}`)
    for (const r of checked) for (const e of r.missed ?? []) missedAt.set(`${r.relay} ${e.id}`, e)
    rescueMissed = missedEvents([{ relay: '', sent: 0, ok: 0, failed: 0, missed: [...missedAt.values()] }])
    rescue = { phase: 'copied', results: checked, missed: rescueMissed.length, ...(snaps?.length ? { snapshots: snaps } : {}) }; d.draw()
    return checked
  }
  async function saveMissed(): Promise<void> {
    const me = d.me()
    if (!me || !rescueMissed.length) return
    const file = backupFile(me, rescueMissed, d.nowMs())
    await d.saveFile?.(file.name.replace('nostr-backup-', 'nostr-not-landed-'), file.text)
  }
  async function saveRescue(): Promise<void> {
    const me = d.me()
    if (!me || rescueSaving === true) return
    const who = me
    rescueSaving = true; d.draw()
    try {
      const events = await collectBackup(d.fetcher, who, rescueRelays())
      if (d.me() !== who) return
      const file = backupFile(who, events, d.nowMs())
      await d.saveFile?.(file.name, file.text)
      rescueSaving = 'done'; rescueSaved = events.length
    } catch { rescueSaving = 'failed' }
    d.draw()
  }

  /** What the reader can choose: which of the relays that lack notes get them, and how many at a time. */
  function choice(): RescueChoice | undefined {
    if (!d.publisher || !rescueLacking) return undefined
    const relays = [...rescueLacking].filter(([, l]) => l.length).map(([relay, l]) => ({ relay, lacks: l.length, on: !off.has(relay) }))
    if (!relays.length) return undefined
    return { relays, file: fromFile, batch, batches: BATCHES, next: [...nextBatch(rescueLacking, (r) => !off.has(r), batch).values()].reduce((n, l) => n + l.length, 0),
      onRelay: (relay, on) => { if (on) off.delete(relay); else off.add(relay); d.draw() }, onBatch: (n) => { batch = n; d.draw() } }
  }

  return {
    props: () => ({ state: rescue, choice: choice(), saving: rescueSaving, savedCount: rescueSaved, restoreNote, onSaveMissed: () => void saveMissed(), ...(d.publisher ? { onRestore: (f: File) => void restoreRescue(f) } : {}), onScan: () => void scanRescue(), onCopy: () => void copyRescue(), onSave: () => void saveRescue() }),
    /** Switching account: nothing of the previous one's check stays (the count of the last saved file does, as before). */
    reset: () => { rescue = { phase: 'idle' }; rescueLacking = null; rescueScan = null; fromFile = false; missedAt = new Map(); off = new Set(); rescueMissed = []; restoreNote = ''; rescueSaving = false },
  }
}
