// Translating with the reader's own AI key (core/translate.ts): the set-up in Settings, notes translated from their "…" (asking once per provider
// before sending anything), and the draft translated from the review. Off until set up; the key stays in this device's storage only. The composer
// and the review belong to the app: they are read through getters, and the draft is written back through the app.
import type { Event as NostrEvent } from 'nostr-tools'
import { checkConfig, hostOf, translate as aiTranslate, underLimit, type AiConfig } from '../../core/translate.js'
import { detectLang, t, type Lang } from '../i18n.js'
import type { TranslationState } from '../render.js'
import type { Composer, Review } from '../sign-ui.js'
import { parseLang, safeGet, safeSet, type KV } from '../store.js'

export interface TranslationDeps {
  kv?: KV
  languages?: readonly string[]
  aiFetch?: typeof fetch
  nowMs?: () => number
  lang: () => Lang
  draw: () => void
  /** Puts a note's translation box in, swaps or takes it out, wherever the note is on screen (without drawing the page again). */
  retranslate: (e: NostrEvent) => void
  composer: () => Composer | null
  review: () => Review | null
  /** Stores the composer's new text as its draft. */
  writeDraft: (c: Composer, text: string) => void
  /** Makes the review again from the composer's text. */
  doReview: () => void
}

export function createTranslation(d: TranslationDeps) {
  const kv = d.kv
  const aiStored = (): AiConfig | null => { try { const c = checkConfig(JSON.parse(safeGet(kv, 'ai') ?? 'null') ?? {}); return 'ok' in c ? c.ok : null } catch { return null } }
  // the language to read translations in: its own setting (the interface may be in English while you would rather read in Spanish), by default the browser's
  let aiTo: Lang = parseLang(safeGet(kv, 'aiTo')) ?? detectLang(d.languages)
  let aiCfg = aiStored(), aiState: { testing: true } | { error: string } | { ok: string } | null = null, aiError: string | null = null
  const translations = new Map<string, TranslationState>()
  const aiFetch = d.aiFetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a))
  const today = () => new Date(d.nowMs?.() ?? Date.now()).toISOString().slice(0, 10)
  function saveAi(c: { base: string; model: string; key: string }): void {
    const r = checkConfig(c)
    if ('error' in r) { aiError = t(d.lang(), r.error === 'base' ? 'aiBadBase' : r.error === 'model' ? 'aiBadModel' : 'aiBadKey'); return d.draw() }
    aiCfg = r.ok; aiError = null; aiState = null; safeSet(kv, 'ai', JSON.stringify(r.ok)); safeSet(kv, 'aiConsent', null); d.draw(); void testAi()
  }
  function changeAiTo(l: Lang): void { aiTo = l; safeSet(kv, 'aiTo', l); translations.clear(); d.draw() }
  function removeAi(): void { aiCfg = null; aiState = null; aiError = null; translations.clear(); safeSet(kv, 'ai', null); safeSet(kv, 'aiConsent', null); d.draw() }
  async function testAi(): Promise<void> {
    if (!aiCfg) return
    aiState = { testing: true }; d.draw()
    const r = await aiTranslate(aiCfg, aiTo === 'es' ? 'Hello, world!' : '¡Hola, mundo!', aiTo, aiFetch)
    aiState = 'text' in r ? { ok: r.text.slice(0, 80) } : { error: r.error }; d.draw()
  }
  /** The "…" asked to translate a note (no action), or the reader answered in its box. The first time with a provider, it asks before sending. */
  async function translateNote(e: NostrEvent, action?: 'go' | 'cancel' | 'hide'): Promise<void> {
    if (!aiCfg) return
    if (action === 'cancel' || action === 'hide') { translations.delete(e.id); return d.retranslate(e) }
    if (!action && safeGet(kv, 'aiConsent') !== aiCfg.base) { translations.set(e.id, { state: 'consent', host: hostOf(aiCfg.base) }); return d.retranslate(e) }
    if (action === 'go') safeSet(kv, 'aiConsent', aiCfg.base)
    const count = underLimit(safeGet(kv, 'aiCount'), today())
    if (!count.ok) { translations.set(e.id, { state: 'error', error: t(d.lang(), 'translateLimit') }); return d.retranslate(e) }
    safeSet(kv, 'aiCount', count.next)
    const cfg = aiCfg
    translations.set(e.id, { state: 'loading' }); d.retranslate(e)
    const r = await aiTranslate(cfg, e.content, aiTo, aiFetch)
    if (!translations.has(e.id)) return // hidden meanwhile
    translations.set(e.id, 'text' in r ? { state: 'done', text: r.text, host: hostOf(cfg.base), model: cfg.model } : { state: 'error', error: r.error }); d.retranslate(e)
  }

  /** Translating the draft from the review: the translation replaces the composer's text (so mentions and hashtags are worked out again) and the
   *  review is made again from it. The reader's own words stay at hand until they publish or leave. */
  let draftTr: { for: Composer; busy: boolean; error?: string; original?: string } | null = null
  async function translateDraft(to: 'en' | 'es'): Promise<void> {
    const c = d.composer()
    if (!aiCfg || !c || !d.review() || draftTr?.busy) return
    const count = underLimit(safeGet(kv, 'aiCount'), today())
    const original = draftTr?.for === c ? draftTr.original : undefined
    if (!count.ok) { draftTr = { for: c, busy: false, error: t(d.lang(), 'translateLimit'), ...(original !== undefined ? { original } : {}) }; return d.draw() }
    safeSet(kv, 'aiCount', count.next)
    draftTr = { for: c, busy: true, ...(original !== undefined ? { original } : {}) }; d.draw()
    const r = await aiTranslate(aiCfg, c.text, to, aiFetch)
    if (d.composer() !== c) return // left meanwhile
    if ('error' in r) { draftTr = { for: c, busy: false, error: r.error, ...(original !== undefined ? { original } : {}) }; return d.draw() }
    draftTr = { for: c, busy: false, original: original ?? c.text }
    c.text = r.text; d.writeDraft(c, r.text); d.doReview()
  }
  function undoTranslate(): void {
    const c = d.composer()
    if (!c || draftTr?.for !== c || draftTr.original === undefined) return
    c.text = draftTr.original; d.writeDraft(c, c.text); draftTr = null; d.doReview()
  }
  return {
    get cfg() { return aiCfg }, get to() { return aiTo }, get state() { return aiState }, get error() { return aiError }, get draft() { return draftTr },
    translations, saveAi, changeAiTo, removeAi, testAi, translateNote, translateDraft, undoTranslate,
  }
}
