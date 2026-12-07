// What notes on screen refer to and is asked for after the page is up, a few at a time: the titles of the articles they link, the zaps of other
// people's notes and the notes they quote. Each queue keeps its answers in a map (the view reads it; Refresh clears it) and asks for the page to be
// drawn again when something arrives. The account and the session are read through getters: an answer for an account that left is dropped.
import type { Event as NostrEvent } from 'nostr-tools'
import { articleInfo, loadArticle } from '../../data/article.js'
import { loadOthersReach, type Reach } from '../../data/reach.js'
import type { Context, Judged, Settings } from '../../core/verdict.js'
import { judgeAll } from '../../core/verdict.js'
import type { Fetcher } from '../../net/fetcher.js'

interface QueueDeps {
  fetcher: Fetcher
  me: () => string | null
  /** Is the account loaded? (nothing is asked before) */
  session: () => unknown
  /** Draws the page again with what arrived. */
  load: () => void
}

/** Titles of the articles referenced in notes, asked once each; the page is drawn again when they arrive. */
export function createArticleTitles(d: QueueDeps): { titles: Map<string, string | null>; want: (pubkey: string, identifier: string, relays?: string[]) => void } {
  const articleTitles = new Map<string, string | null>()
  function wantArticle(pubkey: string, identifier: string, relays?: string[]): void {
    const key = `${pubkey}:${identifier}`
    if (articleTitles.has(key) || !d.session()) return
    articleTitles.set(key, null)
    const who = d.me()
    void loadArticle(d.fetcher, pubkey, identifier, relays ?? []).then((e) => {
      if (d.me() !== who) return
      const title = e ? articleInfo(e).title : ''
      articleTitles.set(key, title || null)
      if (title) d.load()
    }, () => {})
  }
  return { titles: articleTitles, want: wantArticle }
}

/** The zaps of other people's notes (only the zaps): asked for the notes as they are drawn, a moment later, in one go; the page is drawn again if any came. */
export function createZapQueue(d: QueueDeps & { ctx: () => Context; verify?: (e: NostrEvent) => boolean; nameKeys: (keys: string[]) => Promise<void> }): { map: Map<string, Reach | null>; want: (id: string) => void } {
  const zapMap = new Map<string, Reach | null>(), zapWanted = new Set<string>()
  let zapTimer: ReturnType<typeof setTimeout> | undefined
  function wantZaps(id: string): void {
    if (zapMap.has(id) || zapWanted.has(id) || !d.me()) return
    zapWanted.add(id)
    clearTimeout(zapTimer); zapTimer = setTimeout(() => void fetchZaps(), 300)
  }
  async function fetchZaps(): Promise<void> {
    const ids = [...zapWanted]; zapWanted.clear()
    if (!ids.length || !d.session() || !d.me()) return
    for (const id of ids) zapMap.set(id, null) // asked: not again (a refresh asks again)
    const who = d.me()
    let found = new Map<string, Reach>()
    try { found = await loadOthersReach(d.fetcher, ids, d.ctx(), d.verify) } catch { return }
    if (d.me() !== who || !found.size) return
    for (const [id, r] of found) zapMap.set(id, r)
    await d.nameKeys([...new Set([...found.values()].flatMap((r) => (r.who?.zaps ?? []).map(([k]) => k).filter((k): k is string => !!k)))]).catch(() => {})
    if (d.me() === who) d.load()
  }
  return { map: zapMap, want: wantZaps }
}

/** Notes quoted inside other notes: asked for together once the page is up, then the view is built again with them inside. */
export function createQuoteQueue(d: QueueDeps & { ctx: () => Context; settings: () => Settings; nameKeys: (keys: string[]) => Promise<void> }): { map: Map<string, Judged | null>; want: (id: string, relays?: string[]) => void } {
  const quotedMap = new Map<string, Judged | null>()
  const quoteWanted = new Set<string>(), quoteHints = new Map<string, string[]>() // where each quote says its note can be found
  let quoteTimer: ReturnType<typeof setTimeout> | undefined
  function wantQuote(id: string, relays?: string[]): void {
    if (relays?.length && !quoteHints.has(id)) quoteHints.set(id, relays)
    if (quotedMap.has(id) || quoteWanted.has(id)) return
    quoteWanted.add(id)
    clearTimeout(quoteTimer); quoteTimer = setTimeout(() => void fetchQuotes(), 150)
  }
  async function fetchQuotes(): Promise<void> {
    const ids = [...quoteWanted].filter((id) => !quotedMap.has(id)).slice(0, 100)
    quoteWanted.clear()
    if (!ids.length || !d.session() || !d.me()) return
    const who = d.me()
    let found: NostrEvent[] = []
    try { found = await d.fetcher.query({ ids, limit: ids.length }) } catch { /* not found: the button stays */ } // any kind: what is not a note is named in its place
    // the quick question stops at a majority of the relays: a note held by only one of them (or by the relay its quote names) is asked for again,
    // this time waiting for every relay and asking those named relays too
    const missing = ids.filter((id) => !found.some((e) => e.id === id))
    if (missing.length && d.me() === who) {
      const also = [...new Set(missing.flatMap((id) => quoteHints.get(id) ?? []))].slice(0, 4)
      try { found = [...found, ...await d.fetcher.query({ ids: missing, limit: missing.length }, { quick: false, also })] } catch { /* still not found */ }
    }
    if (d.me() !== who || !d.session()) return
    const judged = judgeAll(found.filter((e) => ids.includes(e.id)), d.ctx(), d.settings())
    for (const id of ids) quotedMap.set(id, judged.find((j) => j.event.id === id) ?? null)
    if (!judged.length) return
    await d.nameKeys(judged.map((j) => j.event.pubkey)).catch(() => {})
    if (d.me() === who) d.load()
  }
  return { map: quotedMap, want: wantQuote }
}
