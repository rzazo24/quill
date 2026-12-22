// Profiles (kind 0) and follow lists (kind 3) kept on this device between visits. Asking every relay for hundreds of follow lists each time cost about
// 65 MB a visit. What is kept is shown at once and brought up to date behind the page, for the next time.
// ONLY for reading (names, the follow graph of the filter). Never use it as the base of something to publish: an old follow list signed again would
// unfollow people. The reader's own profile and lists are therefore never served from here (`skip`).
import type { Event, Filter } from 'nostr-tools'
import { newestPerAuthor } from '../data/lists.js'
import { isPartial, type Fetcher } from './fetcher.js'
import type { VerifyMany } from './verifier.js'

/** `e` null: the relays were asked and have none. `at`: last time they were asked for changes. `full`: last time the whole thing was asked for (0: only part of the relays answered). */
export interface Kept { e: Event | null; at: number; full: number }
export interface KeepStore {
  get(kind: number, authors: string[]): Promise<Map<string, Kept>>
  put(kind: number, entries: Map<string, Kept>): Promise<void>
  clear(): Promise<void>
}

const HOUR = 3_600_000, DAY = 24 * HOUR
/** Not asked again within this time. */
export const FRESH_MS = HOUR
/** Past this, asked for whole again instead of "anything new since". */
export const FULL_MS = 7 * DAY
/** "They have none" is believed this long. */
export const ABSENT_MS = DAY
/** What nobody needed for this long is deleted. */
export const UNUSED_MS = 30 * DAY
/** Asked a bit further back than the last time: clocks differ, and an event can reach a relay late. */
const OVERLAP_MS = DAY
/** Does not wait for the slowest relay, and (unlike a plain question) says when too few answered. */
const ASK = { quick: true, grace: 1500 }

export interface KeepingFetcher extends Fetcher { forget(): Promise<void> }

/** Adds `newest` and `remember` (see `Fetcher`) to a fetcher. Without a store it is the same fetcher. */
export function keeping<F extends Fetcher>(f: F, store: KeepStore | undefined, skip: () => string | null, now: () => number = Date.now, random: () => number = Math.random): F & KeepingFetcher {
  if (!store) return { ...f, forget: async () => {} }
  let epoch = 0 // signing out empties the store: an answer still on its way must not fill it again
  const refreshing = new Set<string>()

  const save = async (kind: number, entries: Map<string, Kept>, started: number) => { if (started === epoch && entries.size) await store.put(kind, entries).catch(() => {}) }

  /** Asks the relays and keeps what they say. `since` (ms): only what changed after it. Returns the newest event of each author that sent one. */
  async function ask(kind: number, authors: string[], had: Map<string, Kept>, started: number, since?: number): Promise<Map<string, Event>> {
    const out = new Map<string, Event>(), entries = new Map<string, Kept>()
    const chunks = Array.from({ length: Math.ceil(authors.length / 100) }, (_, i) => authors.slice(i * 100, i * 100 + 100))
    await Promise.all(chunks.map(async (chunk) => {
      const filter: Filter = { kinds: [kind], limit: 200, authors: chunk, ...(since === undefined ? {} : { since: Math.floor((since - OVERLAP_MS) / 1000) }) }
      const events = await f.query(filter, ASK), whole = !isPartial(events), t = now()
      const got = newestPerAuthor(events.filter((e) => e.kind === kind && chunk.includes(e.pubkey)))
      for (const k of chunk) {
        const old = had.get(k), came = got.get(k)
        const e = newestPerAuthor([old?.e, came].filter((x): x is Event => !!x)).get(k)
        if (e) out.set(k, e)
        if (!e && !whole) continue // nothing came, and not enough relays were heard to say there is nothing
        // not all on the same day: the whole lists of everybody at once is what this is here to avoid
        const full = since !== undefined ? old?.full ?? 0 : whole ? t - Math.floor(random() * 3 * DAY) : 0
        entries.set(k, { e: e ?? null, at: whole ? t : old?.at ?? t, full })
      }
    }))
    await save(kind, entries, started)
    return out
  }

  /** Brings what was already shown up to date, for the next visit. */
  async function refresh(kind: number, had: Map<string, Kept>, started: number): Promise<void> {
    const due = [...had].filter(([k, v]) => v.e && (now() - v.at >= FRESH_MS || !v.full) && !refreshing.has(`${kind}:${k}`))
    if (!due.length) return
    for (const [k] of due) refreshing.add(`${kind}:${k}`)
    try {
      const whole = due.filter(([, v]) => now() - v.full >= FULL_MS), changes = due.filter(([, v]) => now() - v.full < FULL_MS)
      if (changes.length) await ask(kind, changes.map(([k]) => k), had, started, Math.min(...changes.map(([, v]) => v.at)))
      if (whole.length) await ask(kind, whole.map(([k]) => k), had, started)
    } finally { for (const [k] of due) refreshing.delete(`${kind}:${k}`) }
  }

  return {
    ...f,
    newest: async (kind, authors) => {
      const all = [...new Set(authors)], own = skip(), started = epoch
      const had = await store.get(kind, all.filter((k) => k !== own)).catch(() => new Map<string, Kept>())
      const absent = new Set([...had].filter(([, v]) => !v.e && now() - v.at < ABSENT_MS).map(([k]) => k))
      const events = [...had.values()].flatMap((v) => (v.e ? [v.e] : []))
      const missing = all.filter((k) => k !== own && !had.get(k)?.e && !absent.has(k))
      const [asked, mine] = await Promise.all([
        missing.length ? ask(kind, missing, new Map(), started) : new Map<string, Event>(),
        own && all.includes(own) ? f.query({ kinds: [kind], limit: 200, authors: [own] }) : [],
      ])
      void refresh(kind, had, started).catch(() => {})
      return { events: [...events, ...asked.values(), ...mine], absent }
    },
    remember: async (kind, events) => {
      const t = now(), own = skip()
      await save(kind, new Map([...newestPerAuthor(events.filter((e) => e.kind === kind && e.pubkey !== own))].map(([k, e]) => [k, { e, at: t, full: t }])), epoch)
    },
    forget: async () => { epoch++; await store.clear().catch(() => {}) },
  }
}

/** The store in the browser. Everything read back has its signature checked again. A browser without IndexedDB, or one where it hangs or fails, just keeps nothing. */
export function browserStore(idb: IDBFactory | undefined, verifyMany: VerifyMany, waitMs = 2000, now: () => number = Date.now): KeepStore | undefined {
  if (!idb) return undefined
  type Row = Kept & { key: string }
  const NAME = 'quill', TABLE = 'newest'
  const inTime = <T>(p: Promise<T>): Promise<T> => new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error('storage does not answer')), waitMs); p.then(resolve, reject).finally(() => clearTimeout(timer)) })
  const done = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = tx.onabort = () => reject(tx.error) })
  let opening: Promise<IDBDatabase> | undefined
  const open = () => (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const r = idb.open(NAME, 1)
    r.onupgradeneeded = () => { r.result.createObjectStore(TABLE, { keyPath: 'key' }).createIndex('at', 'at') }
    r.onerror = () => reject(r.error)
    r.onsuccess = () => {
      const db = r.result
      db.onversionchange = () => { db.close(); opening = undefined }
      db.onclose = () => { opening = undefined }
      resolve(db)
      try {
        const table = db.transaction(TABLE, 'readwrite').objectStore(TABLE)
        const old = table.index('at').getAllKeys(IDBKeyRange.upperBound(now() - UNUSED_MS))
        old.onsuccess = () => { for (const k of old.result) table.delete(k) }
      } catch { /* cleaned another time */ }
    }
  }).catch((e) => { opening = undefined; throw e }))
  return {
    get: async (kind, authors) => {
      const rows = await inTime((async () => {
        const db = await open(), found: Row[] = [], tx = db.transaction(TABLE, 'readonly'), table = tx.objectStore(TABLE)
        for (const k of authors) { const r = table.get(`${kind}:${k}`); r.onsuccess = () => { if (r.result) found.push(r.result as Row) } }
        await done(tx)
        return found
      })())
      const good = rows.filter((r) => typeof r.at === 'number' && typeof r.full === 'number' && (r.e === null || (r.e?.kind === kind && r.key === `${kind}:${r.e.pubkey}`)))
      const signed = good.filter((r) => r.e), ok = await verifyMany(signed.map((r) => r.e!)), bad = new Set(signed.filter((_, i) => !ok[i]))
      return new Map(good.filter((r) => !bad.has(r)).map(({ key, e, at, full }) => [key.slice(key.indexOf(':') + 1), { e, at, full }]))
    },
    put: async (kind, entries) => {
      const tx = (await open()).transaction(TABLE, 'readwrite'), table = tx.objectStore(TABLE)
      for (const [k, v] of entries) table.put({ key: `${kind}:${k}`, ...v } satisfies Row)
      await done(tx)
    },
    clear: async () => { const tx = (await open()).transaction(TABLE, 'readwrite'); tx.objectStore(TABLE).clear(); await done(tx) },
  }
}
