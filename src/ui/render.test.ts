// @vitest-environment happy-dom
import { nip19 } from 'nostr-tools'
import { describe, expect, it, vi } from 'vitest'
import { ev, pk } from '../core/testutil.js'
import type { Judged } from '../core/verdict.js'
import type { ThreadNode } from '../data/feed.js'
import { PHOTO_STALL_MS, renderContent, renderJudged, renderRescue, renderList, renderSummary, renderTree } from './render.js'

const v = { lang: 'en' as const, names: new Map([[pk('a'), 'Ana']]), nowMs: 1_700_001_000_000 }
const shown = (e = ev(pk('a'), 'hello')): Judged => ({ event: e, verdict: { hidden: false, rule: 'default', params: {} } })
const hid = (e = ev(pk('b'), 'buy now')): Judged => ({ event: e, verdict: { hidden: true, rule: 'outside-network', params: { max: 2, hops: 'none' } } })

describe('hostile content stays text', () => {
  const evil = '<img src=x onerror=alert(1)><script>alert(2)</script><a href="javascript:alert(3)">x</a> https://ok.example/path "><svg onload=alert(4)>'
  it('creates no element from a note\'s text', () => {
    const el = renderJudged(shown(ev(pk('a'), evil)), v)
    expect(el.querySelectorAll('img, script, iframe, style, object, embed').length).toBe(0)
    expect(el.querySelectorAll('.body svg, .body img, .body script').length).toBe(0) // the only svg in a card is the app's own icon, never one from the note's text
    expect(el.querySelector('.body')!.textContent).toContain('<img src=x onerror=alert(1)>')
    const links = [...el.querySelectorAll('a.ext')]
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['https://ok.example/path'])
    expect(links[0]!.getAttribute('rel')).toBe('noopener noreferrer nofollow')
    expect(el.querySelector('[onerror], [onload]')).toBeNull()
  })
  it('a hostile display name is only text, too', () => {
    const el = renderJudged(shown(ev(pk('c'), 'hi')), { ...v, names: new Map([[pk('c'), '<b onmouseover=alert(1)>x</b>']]) })
    expect(el.querySelector('b')).toBeNull()
    expect(el.querySelector('header strong')!.textContent).toBe('<b onmouseover=alert(1)>x</b>')
  })
  it('#tags are links to the search with the tag; numbers, words with # inside, addresses and quoted notes are left alone', () => {
    const el = document.createElement('div'); el.append(renderContent('#Nostr and #café, not a#b, #1 or https://x.example/#frag', v))
    expect([...el.querySelectorAll('a.hashtag')].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['#Nostr', '#/tag/nostr'], ['#café', '#/tag/caf%C3%A9']])
    expect(el.textContent).toBe('#Nostr and #café, not a#b, #1 or https://x.example/#frag')
    const plain = document.createElement('div'); plain.append(renderContent('#nostr', { ...v, plainLinks: true })); expect(plain.querySelector('a')).toBeNull()
  })
  it('hidden characters are removed before display', () => {
    expect(renderContent('a‮b​c', v).textContent).toBe('abc')
  })
  it('never loads anything: no src, srcset, poster or external stylesheet anywhere', () => {
    const el = renderList([shown(ev(pk('a'), 'see https://x.example/a.png and ![img](https://x.example/b.jpg)')), hid()], v)
    expect(el.querySelectorAll('[src], [srcset], [poster], link').length).toBe(0)
  })
})

describe('references', () => {
  it('a person becomes @name (or a short npub) and a note becomes a thread link', () => {
    const el = document.createElement('div')
    el.append(renderContent(`hi nostr:${nip19.npubEncode(pk('a'))} and nostr:${nip19.npubEncode(pk('d'))} see nostr:${nip19.noteEncode('e'.repeat(64))}`, v))
    const refs = [...el.querySelectorAll('a.ref, a.thread-link')].map((a) => [a.textContent, a.getAttribute('href')])
    expect(refs[0]).toEqual(['@Ana', '#/user/' + pk('a')]) // a mention opens that account's page
    expect(refs[1]![0]).toMatch(/^@npub1/)
    expect([refs[2]![0]!.trim(), refs[2]![1]]).toEqual(['Quoted note', '#/note/' + 'e'.repeat(64)])
  })
})

describe('a note card', () => {
  it('the quoted-note button keeps its look; the header is [name and time][…], with no thread button: a tap on the note opens its thread', () => {
    const quoting = renderJudged(shown(ev(pk('a'), `see nostr:${nip19.noteEncode('e'.repeat(64))}`)), v)
    expect(quoting.querySelector('header a.thread-link')).toBeNull(); expect(quoting.querySelector('.body a.thread-link')!.textContent).toBe('Quoted note')
    expect(quoting.querySelector('header.tappable')).not.toBeNull(); expect(quoting.querySelector('.body.tappable')).not.toBeNull()
  })
  it('the time is a link to the thread (reachable with a keyboard), and tapping it does not also run the tap-on-the-note navigation', () => {
    const e = ev(pk('a'), 'hi'), el = renderJudged(shown(e), v)
    const link = el.querySelector('header a.time-link') as HTMLAnchorElement
    expect(link.getAttribute('href')).toBe(`#/note/${e.id}`); expect(link.querySelector('time')).not.toBeNull()
    document.body.append(el); location.hash = ''
    link.addEventListener('click', (ev) => ev.preventDefault()) // only the header's own handler could change the address now
    link.click(); expect(location.hash).toBe('')
    el.remove()
  })
  it('the header is always [name and time][menu], however long the name, and the name is never cut', () => {
    for (const name of ['Ana', 'A very long display name that would never fit on one line of a phone']) {
      const el = renderJudged(shown(ev(pk('c'), 'hi')), { ...v, names: new Map([[pk('c'), name]]) })
      expect([...el.querySelector('header')!.children].map((c) => c.tagName.toLowerCase()), name).toEqual(['span', 'span'])
      expect(el.querySelector('header .byline strong')!.textContent).toBe(name); expect(el.querySelector('header .byline time')).not.toBeNull()
    }
  })
})

describe('folding', () => {
  it('a hidden note is a closed <details> with the reason in its summary and the whole note inside', () => {
    const el = renderJudged(hid(), v)
    expect(el.tagName).toBe('DETAILS')
    expect(el.hasAttribute('open')).toBe(false)
    expect(el.querySelector('summary')!.textContent).toMatch(/Hidden: No path from you to this account within 2 hops/)
    expect(el.querySelector('.body')!.textContent).toBe('buy now') // nothing lost
  })
  it('a shown note is a plain article', () => { expect(renderJudged(shown(), v).tagName).toBe('ARTICLE') })
  it('replies nest by depth, capped, and keep their folds', () => {
    const leaf: ThreadNode = { item: hid(), children: [] }
    let node: ThreadNode = { item: shown(), children: [leaf] }
    for (let i = 0; i < 10; i++) node = { item: shown(), children: [node] }
    const els = renderTree([node], v)
    const depths = [...els[0]!.querySelectorAll('.reply')].map((e) => Number(e.getAttribute('data-depth')))
    expect(Math.max(...depths)).toBe(6)
    expect(els[0]!.querySelectorAll('details.folded').length).toBe(1)
  })
})

describe('lists come in pages', () => {
  it('shows 30 notes first, then more on request, and the button goes away with the last one', () => {
    const items = Array.from({ length: 70 }, (_, i) => shown(ev(pk('a'), `note ${i}`)))
    const el = renderList(items, v); document.body.append(el)
    expect(el.querySelectorAll('article.note').length).toBe(30)
    const btn = () => el.querySelector('button.more') as HTMLElement | null
    expect(btn()!.textContent).toBe('Show more (40 left)')
    btn()!.click(); expect(el.querySelectorAll('article.note').length).toBe(60); expect(btn()!.textContent).toBe('Show more (10 left)')
    btn()!.click(); expect(el.querySelectorAll('article.note').length).toBe(70); expect(btn()).toBeNull()
    expect([...el.querySelectorAll('.body')].map((n) => n.textContent)[69]).toBe('note 69') // order kept
    el.remove()
  })
  it('the next page comes on its own when the reader nears the end (a mark a few cards before the last is watched)', () => {
    const watched: { cb: (x: { isIntersecting: boolean }[]) => void; els: Element[] }[] = []
    const real = (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver
    ;(globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = class { els: Element[] = []; constructor(cb: (x: { isIntersecting: boolean }[]) => void) { watched.push({ cb, els: this.els }) } observe(e: Element) { this.els.push(e) } disconnect() { this.els.length = 0 } }
    try {
      const items = Array.from({ length: 70 }, (_, i) => shown(ev(pk('a'), `note ${i}`)))
      const el = renderList(items, v)
      const mark = watched[0]!.els[0]!
      expect(mark.classList.contains('more-mark')).toBe(true)
      expect([...el.children].indexOf(mark)).toBe(22) // 8 cards before the end of the first 30
      watched[0]!.cb([{ isIntersecting: true }]); expect(el.querySelectorAll('article.note').length).toBe(60)
      watched[0]!.cb([{ isIntersecting: true }]); expect(el.querySelectorAll('article.note').length).toBe(70)
      expect(el.querySelector('.more-mark, button.more')).toBeNull() // all there: nothing left to watch
    } finally { (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = real }
  })
  it('a short list has no button; an empty one says so', () => {
    expect(renderList([shown()], v).querySelector('button.more')).toBeNull()
    expect(renderList([], v).textContent).toBe('Nothing here yet.')
  })
})

describe('summary', () => {
  it('says what was hidden and by what; says "nothing hidden" when so', () => {
    const s = renderSummary({ shown: 23, hidden: 9, byRule: { 'muted-author': 4, 'outside-network': 5 } }, v, () => {})
    expect(s.textContent).toContain('23 shown · 9 hidden')
    expect(s.textContent).toContain('4 muted accounts, 5 outside your network')
    expect(renderSummary({ shown: 3, hidden: 0, byRule: {} }, v, () => {}).textContent).toContain('Nothing hidden')
  })
})

describe('a tap on the text opens the conversation', () => {
  const tap = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  it('opens the thread of the tapped note', () => {
    const e = ev(pk('a'), 'hello'); location.hash = '#/mentions'
    const card = renderJudged(shown(e), v); document.body.append(card)
    tap(card.querySelector('.body')!)
    expect(location.hash).toBe(`#/note/${e.id}`); card.remove()
  })
  it('leaves links alone and stays in the thread you are already in', () => {
    const e = ev(pk('a'), 'see https://example.com/x'); location.hash = '#/mentions'
    const card = renderJudged(shown(e), v); document.body.append(card)
    tap(card.querySelector('.body a')!)
    expect(location.hash).toBe('#/mentions')
    location.hash = `#/note/${e.id}?from=zz`; tap(card.querySelector('.body')!)
    expect(location.hash).toBe(`#/note/${e.id}?from=zz`); card.remove()
  })
})

describe('your notes, safe: the result of a copy', () => {
  const noop = () => {}
  const shown = (results: { relay: string; ok: number; failed: number; reason?: string }[]) => renderRescue({ state: { phase: 'copied', results }, saving: false, onScan: noop, onCopy: noop, onSave: noop }, v).textContent!
  it('says that a relay may refuse notes by its own rules, only when one did', () => {
    expect(shown([{ relay: 'wss://a.example', ok: 3, failed: 2, reason: 'blocked: web of trust' }])).toContain('That is their choice, not a fault')
    expect(shown([{ relay: 'wss://a.example', ok: 3, failed: 0 }])).not.toContain('their choice')
  })
})

describe('Show more', () => {
  const many = Array.from({ length: 70 }, (_, i) => ({ event: ev(pk('a'), `note ${i}`), verdict: { hidden: false, rule: 'default', params: {} } }) as Judged)
  const cards = (el: HTMLElement) => el.querySelectorAll('article.note').length
  it('a list drawn again keeps what the reader opened (by its key); another list starts at one page', () => {
    const pages = new Map<string, number>(), view = { ...v, pages }
    const first = renderList(many, view, 'mentions')
    expect(cards(first)).toBe(30); (first.querySelector('button.more') as HTMLButtonElement).click(); expect(cards(first)).toBe(60)
    const again = renderList(many, view, 'mentions')
    expect(cards(again)).toBe(60); expect(again.querySelector('button.more')!.textContent).toBe('Show more (10 left)')
    expect(cards(renderList(many, view, 'me'))).toBe(30); expect(cards(renderList(many, view))).toBe(30)
  })
})

describe('the "…" menu with a keyboard', () => {
  it('opening it puts the focus on the first choice, arrows move round it, Escape closes it and gives the focus back to "…"', () => {
    const shown = { event: ev(pk('a'), 'hello'), verdict: { hidden: false, rule: 'followed', reasons: [] } } as unknown as Judged
    const el = renderJudged(shown, { ...v, copy: () => {} }); document.body.append(el)
    const menu = el.querySelector('.more-menu')!, btn = menu.querySelector('.more-btn') as HTMLElement, items = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')]
    const key = (k: string) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }))
    btn.click(); expect(menu.classList.contains('open')).toBe(true); expect(document.activeElement).toBe(items[0])
    key('ArrowDown'); expect(document.activeElement).toBe(items[1])
    key('ArrowUp'); key('ArrowUp'); expect(document.activeElement).toBe(items[items.length - 1]) // round from the first to the last
    key('Home'); expect(document.activeElement).toBe(items[0])
    key('Escape'); expect(menu.classList.contains('open')).toBe(false); expect(document.activeElement).toBe(btn)
    el.remove()
  })
})

describe('a photo that does not load', () => {
  const A = 'b1674191a88ec5cdd733e4240a81803105dc412d6c6708d53ab94fc248f4f553'
  const dead = `https://dead.example/${A}.jpg`
  /** Pictures load only from the addresses given; everything asked is recorded. */
  function fakeImages(good: string[]) {
    const asked: string[] = []
    class FakeImage { onload: (() => void) | null = null; onerror: (() => void) | null = null; referrerPolicy = ''
      set src(s: string) { asked.push(s); setTimeout(() => (good.includes(s) ? this.onload?.() : this.onerror?.()), 0) } }
    const old = globalThis.Image; (globalThis as { Image: unknown }).Image = FakeImage
    return { asked, restore: () => { (globalThis as { Image: unknown }).Image = old } }
  }
  const fail = (root: Element) => root.querySelectorAll('img').forEach((i) => i.dispatchEvent(new Event('error')))

  it('loaded by itself and failing: a button to look elsewhere, and nothing is asked of any other server until it is pressed', async () => {
    const imgs = fakeImages([`https://b.example/${A}.jpg`]); let asked = 0
    const view = { ...v, autoImages: () => true, photoServersOf: async () => { asked++; return ['https://b.example'] } }
    const el = document.createElement('div'); el.append(renderContent(`look ${dead}`, view, undefined, [pk('a')], { author: pk('a'), tags: [] }))
    fail(el)
    const btn = el.querySelector('button.pic-find') as HTMLButtonElement
    expect(btn).not.toBeNull(); expect(asked).toBe(0); expect(imgs.asked).toEqual([])
    btn.click(); await new Promise((r) => setTimeout(r, 20))
    expect(asked).toBe(1); expect(imgs.asked).toEqual([`https://b.example/${A}.jpg`])
    expect(el.querySelector('img')!.getAttribute('src')).toBe(`https://b.example/${A}.jpg`)
    expect(el.textContent).toContain(`https://b.example/${A}.jpg`) // the copy's whole address is shown
    imgs.restore()
  })
  it('a server that hangs is given up on after a few seconds and the next one is tried', async () => {
    vi.useFakeTimers()
    const asked: string[] = []
    class HangingImage { onload: (() => void) | null = null; onerror: (() => void) | null = null; referrerPolicy = ''
      set src(s: string) { if (!s) return; asked.push(s); if (s.includes('c.example')) setTimeout(() => this.onload?.(), 10) } } // b never answers
    const old = globalThis.Image; (globalThis as { Image: unknown }).Image = HangingImage
    const view = { ...v, autoImages: () => true, photoServersOf: async () => ['https://b.example', 'https://c.example'] }
    const el = document.createElement('div'); el.append(renderContent(dead, view, undefined, [pk('a')], { author: pk('a'), tags: [] }))
    fail(el); (el.querySelector('button.pic-find') as HTMLButtonElement).click()
    await vi.advanceTimersByTimeAsync(100); expect(asked).toEqual([`https://b.example/${A}.jpg`])
    await vi.advanceTimersByTimeAsync(8000)
    expect(asked).toEqual([`https://b.example/${A}.jpg`, `https://c.example/${A}.jpg`])
    expect(el.querySelector('img')!.getAttribute('src')).toBe(`https://c.example/${A}.jpg`)
    ;(globalThis as { Image: unknown }).Image = old; vi.useRealTimers()
  })
  it('found nowhere: says so and lists what was tried', async () => {
    const imgs = fakeImages([])
    const view = { ...v, autoImages: () => true, photoServersOf: async () => ['https://b.example', 'https://c.example'] }
    const el = document.createElement('div'); el.append(renderContent(dead, view, undefined, [pk('a')], { author: pk('a'), tags: [] }))
    fail(el); (el.querySelector('button.pic-find') as HTMLButtonElement).click(); await new Promise((r) => setTimeout(r, 30))
    expect([...el.querySelectorAll('.pic-tried li')].map((li) => li.textContent)).toEqual([`https://b.example/${A}.jpg`, `https://c.example/${A}.jpg`])
    expect(el.querySelector('button.pic-find')).toBeNull()
    imgs.restore()
  })
  it('an address without a hash, or a note whose imeta claims another hash: no button', () => {
    const view = { ...v, autoImages: () => true, photoServersOf: async () => ['https://b.example'] }
    for (const [url, tags] of [['https://dead.example/cat.jpg', []], [dead, [['imeta', `url ${dead}`, `x ${'c'.repeat(64)}`]]]] as const) {
      const el = document.createElement('div'); el.append(renderContent(url, view, undefined, [pk('a')], { author: pk('a'), tags: tags as unknown as string[][] }))
      fail(el)
      expect(el.querySelector('button.pic-find')).toBeNull()
      expect(el.textContent).toContain('did not load')
    }
  })
})

describe('blossom: addresses in a note (BUD-10)', () => {
  const A = 'b1674191a88ec5cdd733e4240a81803105dc412d6c6708d53ab94fc248f4f553', P = 'ec4425ff5e9446080d2f70440188e3ca5d6da8713db7bdeef73d0ed54d9093f0'
  function images(good: string[]) {
    const asked: string[] = []
    class Img { onload: (() => void) | null = null; onerror: (() => void) | null = null; referrerPolicy = ''; set src(s: string) { if (!s) return; asked.push(s); setTimeout(() => (good.includes(s) ? this.onload?.() : this.onerror?.()), 0) } }
    const old = globalThis.Image; (globalThis as { Image: unknown }).Image = Img
    return { asked, restore: () => { (globalThis as { Image: unknown }).Image = old } }
  }
  it('a picture waits for a tap; then its servers are tried, then its author\'s list, and the copy found is shown with its whole address', async () => {
    const imgs = images([`https://c.example/${A}.jpg`]); const lists: string[] = []
    const view = { ...v, autoImages: () => true, photoServersOf: async (pk: string) => { lists.push(pk); return pk === P ? ['https://c.example'] : [] } }
    const el = document.createElement('div'); el.append(renderContent(`blossom:${A}.jpg?xs=b.example&as=${P}`, view, undefined, [pk('a')], { author: pk('a'), tags: [] }))
    expect(imgs.asked).toEqual([]); expect(lists).toEqual([]) // nothing asked of anyone before the tap, even with pictures loading by themselves
    ;(el.querySelector('button.pic-btn') as HTMLButtonElement).click(); await new Promise((r) => setTimeout(r, 30))
    expect(imgs.asked).toEqual([`https://b.example/${A}.jpg`, `https://c.example/${A}.jpg`])
    expect(el.querySelector('img')!.getAttribute('src')).toBe(`https://c.example/${A}.jpg`)
    expect(el.textContent).toContain(`https://c.example/${A}.jpg`)
    imgs.restore()
  })
  it('a picture on screen that neither loads nor fails within PHOTO_STALL_MS says it did not load; one not yet on screen is left alone', () => {
    vi.useFakeTimers()
    const watched: { cb: (x: { isIntersecting: boolean }[]) => void; els: Element[] }[] = []
    const real = (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver
    ;(globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = class { els: Element[] = []; constructor(cb: (x: { isIntersecting: boolean }[]) => void) { watched.push({ cb, els: this.els }) } observe(e: Element) { this.els.push(e) } disconnect() { this.els.length = 0 } }
    try {
      const view = { ...v, autoImages: () => true }
      const el = document.createElement('div'); document.body.append(el)
      el.append(renderContent(`https://slow.example/${A}.jpg`, view, undefined, [pk('a')], { author: pk('a'), tags: [] }))
      expect(el.querySelector('img')).not.toBeNull()
      vi.advanceTimersByTime(PHOTO_STALL_MS * 2); expect(el.querySelector('img')).not.toBeNull() // never scrolled into view: no clock yet
      watched[0]!.cb([{ isIntersecting: true }])
      vi.advanceTimersByTime(PHOTO_STALL_MS - 1); expect(el.querySelector('img')).not.toBeNull()
      vi.advanceTimersByTime(1)
      expect(el.querySelector('img')).toBeNull(); expect(el.textContent).toContain('did not load'); expect(el.textContent).toContain(`https://slow.example/${A}.jpg`)
      el.remove()
    } finally { (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = real; vi.useRealTimers() }
  })
  it('a file that is not a picture stays as text; in a quoted note a picture is only named', () => {
    const view = { ...v, photoServersOf: async () => [] }
    const el = document.createElement('div'); el.append(renderContent(`doc blossom:${A}.pdf?xs=b.example`, view))
    expect(el.querySelector('button')).toBeNull(); expect(el.textContent).toContain(`blossom:${A}.pdf?xs=b.example`)
    const q = document.createElement('div'); q.append(renderContent(`blossom:${A}.png`, { ...view, plainLinks: true }))
    expect(q.textContent).toBe('[picture · Blossom]')
  })
})

describe('custom emoji (NIP-30)', () => {
  const tags = [['emoji', 'soapbox', 'https://e.example/soap.png'], ['emoji', 'bad', 'http://e.example/x.png']]
  const view = { ...v, emoji: (u: string) => `/avatar?u=${encodeURIComponent(u)}&s=48` }
  it('a :code: named in the note\'s tags is drawn through Quill\'s server; unknown codes, http pictures and readers without the server keep the text', () => {
    const el = document.createElement('div'); el.append(renderContent('hi :soapbox: and :bad: and :none:', view, undefined, [], { author: pk('a'), tags }))
    const imgs = el.querySelectorAll('img.emoji'); expect(imgs.length).toBe(1)
    expect(imgs[0]!.getAttribute('src')).toBe('/avatar?u=https%3A%2F%2Fe.example%2Fsoap.png&s=48'); expect(imgs[0]!.getAttribute('alt')).toBe(':soapbox:')
    expect(el.textContent).toBe('hi  and :bad: and :none:')
    const plain = document.createElement('div'); plain.append(renderContent('hi :soapbox:', v, undefined, [], { author: pk('a'), tags }))
    expect(plain.querySelector('img')).toBeNull(); expect(plain.textContent).toBe('hi :soapbox:')
  })
})
