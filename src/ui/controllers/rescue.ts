// "Your notes, safe" (Settings): the check of which relays hold the reader's notes, the copy to the ones that lack them, the file, and a saved file
// sent back. Its state and actions; the card is renderRescue in ui/render.ts. It reads the account, the relay lists and the language through getters.
import type { Event as NostrEvent } from 'nostr-tools'
import { backupFile, checkHeld, collectBackup, copyNotes, coverage, missedEvents, readBackup, scanNotes, snapshots, type CopyResult } from '../../data/rescue.js'
import type { Fetcher } from '../../net/fetcher.js'
import type { Publisher } from '../../net/publisher.js'
import { t, type Lang } from '../i18n.js'
import type { RescueProps, RescueState } from '../render.js'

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

export function createRescue(d: RescueDeps): { props: () => RescueProps; reset: () => void } {
  let rescueMissed: NostrEvent[] = [] // what the last copy or restore could not land, for the file that feeds it back in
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
  async function scanRescue(): Promise<void> {
    const me = d.me()
    if (!me || rescue.phase === 'scanning' || rescue.phase === 'copying') return
    const who = me, list = rescueRelays()
    rescue = { phase: 'scanning', done: 0, of: list.length }; d.draw()
    try {
      const scan = await scanNotes(d.fetcher, who, list, (done) => { if (d.me() === who && rescue.phase === 'scanning') rescueProgress({ ...rescue, done }) }) // never the remembered answers: this is about what the relays hold NOW
      if (d.me() !== who) return
      const cov = coverage(scan, d.relays())
      rescueLacking = cov.lacking
      rescue = { phase: 'scanned', total: cov.total, single: cov.single, missing: cov.missing, toCopy: [...cov.lacking.values()].reduce((n, l) => n + l.length, 0), perRelay: scan.perRelay }
    } catch { rescue = { phase: 'idle' } }
    d.draw()
  }
  async function copyRescue(): Promise<void> {
    const me = d.me(), publisher = d.publisher
    if (!me || !publisher || !rescueLacking || rescue.phase !== 'scanned') return
    const who = me, lacking = rescueLacking
    rescue = { phase: 'copying', done: 0, of: rescue.toCopy, from: rescue }; d.draw()
    const results = await copyNotes(publisher, lacking, (done, of) => { if (d.me() === who && rescue.phase === 'copying') rescueProgress({ ...rescue, done, of }) })
    if (d.me() !== who) return
    rescueLacking = null
    await finishCopy(who, lacking, results)
  }
  /** A file saved here (or any JSON list of events): this account's signed events go back to its relays, unchanged. */
  async function restoreRescue(file: File): Promise<void> {
    const me = d.me(), publisher = d.publisher
    if (!me || !publisher || rescue.phase === 'scanning' || rescue.phase === 'copying') return
    const who = me
    let text = ''
    try { text = await file.text() } catch { text = '' }
    const { events, skipped } = readBackup(text, who, d.verify)
    if (!events.length) { restoreNote = t(d.lang(), 'rescueRestoreNone'); return d.draw() }
    restoreNote = [t(d.lang(), 'rescueRestoreRead', { n: events.length }), skipped ? t(d.lang(), 'rescueRestoreSkipped', { n: skipped }) : ''].filter(Boolean).join(' · ')
    const lacking = new Map(rescueRelays().map((r) => [r, events]))
    rescue = { phase: 'copying', done: 0, of: events.length * lacking.size }; d.draw()
    const results = await copyNotes(publisher, lacking, (done, of) => { if (d.me() === who && rescue.phase === 'copying') rescueProgress({ ...rescue, done, of }) })
    if (d.me() !== who) return
    rescueLacking = null
    await finishCopy(who, lacking, results, snapshots(events))
  }
  /** After sending: ask each relay what it really kept (an "ok" is not a copy), then show it, with what did not land ready to download. */
  async function finishCopy(who: string, sent: Map<string, NostrEvent[]>, results: CopyResult[], snaps?: { kind: number; at: number }[]): Promise<void> {
    if (rescue.phase === 'copying') { rescue = { ...rescue, checking: true }; d.draw() }
    const checked = await checkHeld(d.fetcher, sent, results)
    if (d.me() !== who) return
    rescueMissed = missedEvents(checked)
    rescue = { phase: 'copied', results: checked, missed: rescueMissed.length, ...(snaps?.length ? { snapshots: snaps } : {}) }; d.draw()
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

  return {
    props: () => ({ state: rescue, saving: rescueSaving, savedCount: rescueSaved, restoreNote, onSaveMissed: () => void saveMissed(), ...(d.publisher ? { onRestore: (f: File) => void restoreRescue(f) } : {}), onScan: () => void scanRescue(), onCopy: () => void copyRescue(), onSave: () => void saveRescue() }),
    /** Switching account: nothing of the previous one's check stays (the count of the last saved file does, as before). */
    reset: () => { rescue = { phase: 'idle' }; rescueLacking = null; rescueMissed = []; restoreNote = ''; rescueSaving = false },
  }
}
