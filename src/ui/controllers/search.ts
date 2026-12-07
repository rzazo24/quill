// Search. Every note Quill draws or lists is kept here (newest wins, up to a few thousand) so it can be found again without asking anyone; a single
// #tag is also asked of the reader's own relays, and the network (NIP-50 relays) only when the reader chooses it. The page is built once and kept:
// typing only redraws the results under the box, so the box keeps its focus and what was typed.
import type { Context, Judged, Settings } from '../../core/verdict.js'
import { matchNotes, matchPeople, MIN_QUERY, parseTarget, searchNetwork, searchTag, SEARCH_RELAYS, tagOf, type Found, type SearchKind } from '../../data/search.js'
import type { Fetcher } from '../../net/fetcher.js'
import { h } from '../dom.js'
import { t, type Key, type Lang } from '../i18n.js'
import { icon } from '../icons.js'
import { avatarEl, PAGE, renderList, type View } from '../render.js'

export interface SearchDeps {
  fetcher: Fetcher
  /** Relays that can search text (NIP-50); none: no network search. */
  searchFetcher?: Fetcher
  location: Pick<Location, 'hash'>
  onHash: (cb: () => void) => void
  setHash: (hash: string) => void
  /** Is this the search page? (it is opened again from another page: back to what is loaded) */
  isSearch: () => boolean
  me: () => string | null
  session: () => unknown
  ctx: () => Context
  settings: () => Settings
  lang: () => Lang
  view: () => View
  names: () => Map<string, string>
  followedTags: () => string[]
  toggleTag: (tag: string) => void
  nameThem: (items: Judged[]) => Promise<void>
}

export function createSearch(d: SearchDeps) {
  const knownNotes = new Map<string, Judged>()
  function rememberNotes(list: Judged[]): void {
    for (const j of list) { knownNotes.delete(j.event.id); knownNotes.set(j.event.id, j) }
    while (knownNotes.size > 5000) knownNotes.delete(knownNotes.keys().next().value!)
  }
  let searchQuery = ''
  let searchKind: SearchKind = 'all' // All | People | Notes, under the box
  let searchWhere: 'loaded' | 'network' = 'loaded' // back to 'loaded' every time the search opens: the network sends what is typed to third parties
  let netTimer: ReturnType<typeof setTimeout> | undefined
  let searchOpen = false, searchFiltersPaint: (() => void) | null = null
  let searchHintEl: HTMLElement | null = null
  let searchNet: { query: string; kind: SearchKind; state: 'loading' } | { query: string; kind: SearchKind; state: 'failed' } | { query: string; kind: SearchKind; state: 'done'; notes: Judged[]; people: Found[] } | null = null
  let searchInput: HTMLInputElement | null = null
  // a single #tag is also asked of the reader's own relays (they all filter by tag), a moment after typing stops
  let tagSearch: { tag: string; state: 'loading' | 'failed' | 'done'; notes: Judged[] } | null = null
  let tagTimer: ReturnType<typeof setTimeout> | undefined
  function askTag(tag: string): void {
    if (tagSearch?.tag === tag) return
    tagSearch = { tag, state: 'loading', notes: [] }
    clearTimeout(tagTimer)
    tagTimer = setTimeout(() => void (async () => {
      const who = d.me()
      try {
        const notes = await searchTag(d.fetcher, tag, d.ctx(), d.settings())
        if (d.me() !== who || tagSearch?.tag !== tag) return
        await d.nameThem(notes.slice(0, PAGE)).catch(() => {})
        if (tagSearch?.tag === tag) tagSearch = { tag, state: 'done', notes }
      } catch { if (tagSearch?.tag === tag) tagSearch = { tag, state: 'failed', notes: [] } }
      drawSearch()
    })(), 400)
  }
  let searchResults: HTMLElement | null = null
  let searchTip: HTMLElement | null = null
  let searchPageEl: HTMLElement | null = null
  /** `#/tag/<tag>` (a hashtag tapped in a note) puts `#tag` in the box, once per tap: what the reader types afterwards stays theirs. */
  let tagFromHash: string | null = null
  function takeTagFromHash(): void {
    const m = /^#\/tag\/([^/]+)$/.exec(d.location.hash), tag = m ? tagOf('#' + ((): string => { try { return decodeURIComponent(m[1]!) } catch { return '' } })()) : null
    if (tag === tagFromHash) return
    tagFromHash = tag
    if (!tag) return
    searchQuery = '#' + tag; searchWhere = 'loaded'; searchFiltersPaint?.()
    if (searchInput) searchInput.value = searchQuery
  }
  function searchPage(): HTMLElement {
    takeTagFromHash()
    if (searchPageEl) { drawSearch(); return searchPageEl }
    d.onHash(() => { // opened again from another page: back to what is loaded (the network is chosen on purpose, each time)
      const r = d.isSearch()
      if (r && !searchOpen) { searchWhere = 'loaded'; searchFiltersPaint?.() }
      searchOpen = r
    })
    searchOpen = true
    const lang = d.lang()
    searchInput = h('input', { type: 'search', class: 'search-box', placeholder: t(lang, 'searchPlaceholder'), 'aria-label': t(lang, 'search'), autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', enterkeyhint: 'search' }) as HTMLInputElement
    searchInput.value = searchQuery
    searchInput.addEventListener('input', () => { searchQuery = searchInput!.value; drawSearch() })
    searchResults = h('div', { class: 'stack search-results' })
    searchHintEl = h('p', { class: 'meta search-note' })
    const form = h('form', { class: 'card search-form', role: 'search', onSubmit: (e: Event) => { e.preventDefault(); const target = parseTarget(searchQuery); if (target) d.setHash(target.kind === 'user' ? `#/user/${target.pubkey}` : `#/note/${target.id}`); else searchInput?.blur() } },
      h('label', { class: 'search-row' }, icon('search', 20), searchInput), filters(), searchHintEl, searchTip = h('p', { class: 'meta search-note', hidden: true }, t(lang, 'searchType')))
    searchPageEl = h('div', { class: 'stack search' }, form, searchResults)
    drawSearch()
    setTimeout(() => { if (searchInput?.isConnected && !searchQuery) searchInput.focus() }, 0) // opened to type: the box is ready
    return searchPageEl
  }
  /** "Filters · People · Network": one small button that says what is chosen; it opens two groups, Show (All | People | Notes) and Search in
   *  (What is loaded | The network). Its parts are lit in place: the box keeps its cursor. */
  function filters(): HTMLElement {
    const lang = d.lang()
    const summary = h('span', {})
    const toggle = h('button', { type: 'button', class: 'thread-link search-filters-btn', 'aria-expanded': 'false', onClick: () => { panel.hidden = !panel.hidden; toggle.setAttribute('aria-expanded', String(!panel.hidden)) } }, icon('gear', 14), summary)
    const group = <K extends string>(label: string, keys: readonly K[], get: () => K, set: (k: K) => void, text: (k: K) => string) => {
      const seg = h('div', { class: 'seg search-kind', role: 'group', 'aria-label': label })
      for (const k of keys) seg.append(h('button', { type: 'button', 'data-k': k, onClick: () => { set(k); paint(); drawSearch() } }, text(k)))
      return { el: h('div', { class: 'search-filter-group' }, h('span', { class: 'meta' }, label), seg), seg, get }
    }
    const show = group(t(lang, 'searchKind'), ['all', 'people', 'notes'] as const, () => searchKind, (k) => { searchKind = k }, (k) => t(lang, `searchKind_${k}` as Key))
    const where = group(t(lang, 'searchWhere'), ['loaded', 'network'] as const, () => searchWhere, (k) => { searchWhere = k }, (k) => t(lang, `searchWhere_${k}` as Key))
    const panel = h('div', { class: 'search-filters', hidden: true }, show.el, where.el)
    function paint() {
      const lang = d.lang()
      for (const g of [show, where]) for (const b of g.seg.querySelectorAll('button')) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.k === g.get()))
      const parts = [searchKind === 'all' ? null : t(lang, `searchKind_${searchKind}` as Key), searchWhere === 'network' ? t(lang, 'searchWhere_network') : null].filter(Boolean)
      summary.textContent = [t(lang, 'searchFilters'), ...parts].join(' · ')
      toggle.classList.toggle('on', parts.length > 0)
    }
    paint(); searchFiltersPaint = () => { paint(); drawSearch() }
    return h('div', { class: 'search-filters-box' }, toggle, panel)
  }
  function drawSearch(): void {
    if (!searchResults || !d.session()) return
    const lang = d.lang(), followedTags = d.followedTags()
    const q = searchQuery.trim(), v = d.view(), parts: (HTMLElement | null)[] = []
    if (searchHintEl) searchHintEl.textContent = searchWhere === 'network' ? t(lang, 'searchNetHint', { relays: SEARCH_RELAYS.map((r) => r.replace(/^wss:\/\//, '')).join(' · ') }) : t(lang, 'searchHint')
    const target = parseTarget(q)
    const wantPeople = searchKind !== 'notes', wantNotes = searchKind !== 'people'
    if (target) parts.push(h('p', {}, h('a', { class: 'button primary', href: target.kind === 'user' ? `#/user/${target.pubkey}` : `#/note/${target.id}` }, t(lang, target.kind === 'user' ? 'searchOpenAccount' : 'searchOpenNote'))))
    else if (q.length < MIN_QUERY) { /* the tip under the box says what to type */ }
    else if (searchWhere === 'network') {
      // the search relays, asked a moment after typing stops (not on every letter); only what is chosen in Show
      const net = searchNet?.query === q && searchNet.kind === searchKind ? searchNet : null
      if (!net) { clearTimeout(netTimer); netTimer = setTimeout(() => void runNetSearch(q), 600); parts.push(h('p', { class: 'status loading', role: 'status' }, h('span', {}, t(lang, 'searchNetLoading')))) }
      else if (net.state === 'loading') parts.push(h('p', { class: 'status loading', role: 'status' }, h('span', {}, t(lang, 'searchNetLoading'))))
      else if (net.state === 'failed') parts.push(h('p', { class: 'error' }, t(lang, 'searchNetFailed')), h('p', {}, h('button', { type: 'button', onClick: () => void runNetSearch(q) }, t(lang, 'searchRetry'))))
      else {
        const people = wantPeople ? net.people : [], notes = wantNotes ? net.notes : []
        if (people.length) parts.push(peopleCard(t(lang, 'searchPeople'), people, v))
        if (notes.length) parts.push(h('h2', { class: 'section' }, `${t(lang, 'searchNotes')} · ${notes.length}`), renderList(notes, { ...v, seen: undefined })) // not "loaded"
        if (!people.length && !notes.length) parts.push(h('p', { class: 'empty' }, t(lang, 'searchNetNone')))
      }
    } else {
      const tag = wantNotes ? tagOf(q) : null
      if (tag) askTag(tag); else { clearTimeout(tagTimer); tagSearch = null }
      const people = wantPeople ? matchPeople(d.names(), q, d.ctx()) : [], local = wantNotes ? matchNotes(knownNotes.values(), q) : []
      const fromTag = tagSearch?.tag === tag && tagSearch.state === 'done' ? tagSearch.notes.filter((j) => !local.some((l) => l.event.id === j.event.id)) : []
      const notes = [...local, ...fromTag].sort((a, b) => b.event.created_at - a.event.created_at)
      if (tag) parts.push(h('div', { class: 'tag-follow' }, h('button', { type: 'button', class: followedTags.includes(tag) ? 'on' : 'primary', 'aria-pressed': String(followedTags.includes(tag)), onClick: () => d.toggleTag(tag) }, t(lang, followedTags.includes(tag) ? 'tagUnfollow' : 'tagFollow', { tag })), h('p', { class: 'meta' }, t(lang, 'tagFollowHelp'))))
      if (tag && tagSearch?.tag === tag && tagSearch.state !== 'done') parts.push(h('p', { class: tagSearch.state === 'loading' ? 'status loading' : 'meta', role: 'status' }, h('span', {}, t(lang, tagSearch.state === 'loading' ? 'searchTagLoading' : 'searchTagFailed', { tag: '#' + tag }))))
      if (people.length) parts.push(peopleCard(t(lang, 'searchPeople'), people, v))
      if (notes.length) parts.push(h('h2', { class: 'section' }, `${t(lang, 'searchNotes')} · ${notes.length}`), renderList(notes, { ...v, seen: undefined }))
      if (!people.length && !notes.length) parts.push(h('p', { class: 'empty' }, t(lang, d.searchFetcher ? 'searchNoneTryNetwork' : 'searchNone')))
    }
    if (searchTip) searchTip.hidden = !!target || q.length >= MIN_QUERY
    searchResults.replaceChildren(...parts.filter((x): x is HTMLElement => x !== null))
  }
  function peopleCard(title: string, people: Found[], v: View): HTMLElement {
    return h('section', { class: 'card search-people' }, h('h2', {}, `${title} · ${people.length}`),
      h('ul', {}, ...people.map((p) => h('li', {}, h('a', { href: `#/user/${p.pubkey}` }, avatarEl(p.pubkey, v), h('strong', {}, p.name)), p.relation === 'none' ? null : h('span', { class: 'meta' }, t(d.lang(), p.relation === 'follow' ? 'relFollow' : 'relNetwork'))))))
  }
  async function runNetSearch(q: string): Promise<void> {
    if (!d.searchFetcher || !d.session() || searchWhere !== 'network' || searchQuery.trim() !== q) return
    const who = d.me(), kind = searchKind
    searchNet = { query: q, state: 'loading', kind }; drawSearch()
    try {
      const found = await searchNetwork(d.searchFetcher, q, d.ctx(), d.settings(), kind)
      if (d.me() !== who) return
      await d.nameThem(found.notes.slice(0, PAGE)).catch(() => {})
      if (d.me() !== who || searchNet?.query !== q || searchNet.kind !== kind) return
      searchNet = { query: q, state: 'done', notes: found.notes, people: found.people, kind }
    } catch { if (searchNet?.query === q && searchNet.kind === kind) searchNet = { query: q, state: 'failed', kind } }
    drawSearch()
  }
  return {
    page: searchPage, draw: drawSearch, remember: rememberNotes,
    /** The search box, once the page is built (the drawing gives it the focus back). */
    get input() { return searchInput },
  }
}
