// The reader's description (the `about` of their profile): shown under their name, and editable with a signer. A profile is one event that a new one
// replaces whole, so the newest one is read right before signing and only `about` changes (see core/profileedit.ts). The text box is kept across
// redraws while editing, so what is typed and the cursor stay; the app's drawing asks for it to give it the focus back.
import type { Event as NostrEvent } from 'nostr-tools'
import { aboutOf, aboutTemplate, MAX_ABOUT_CHARS, PROFILE_KIND } from '../../core/profileedit.js'
import { loadFollowList } from '../../data/followlist.js'
import type { Fetcher } from '../../net/fetcher.js'
import type { SignerApi } from '../../sign/pipeline.js'
import type { Template } from '../../sign/policy.js'
import { h } from '../dom.js'
import { problemText, t, type Lang } from '../i18n.js'
import { renderContent, type View } from '../render.js'

export interface AboutDeps {
  signer?: SignerApi
  fetcher: Fetcher & { clear(): void }
  me: () => string | null
  /** A signature in progress elsewhere: Save waits. */
  busy: () => boolean
  lang: () => Lang
  view: () => View
  nowSec: () => number
  say: (kind: 'info' | 'error', text: string, ms?: number) => void
  draw: () => void
  send: (template: Template, opts: { profileBase?: NostrEvent }) => Promise<boolean>
  /** The publishing card closes when every relay took it (the notice says the rest). */
  closeResultIfAllOk: () => void
  verifyWaitsMs?: number[]
}

export function createAbout(d: AboutDeps) {
  const fetcher = d.fetcher
  let myProfile: NostrEvent | null | undefined // undefined: not read yet; null: none found
  let aboutEdit: { text: string; busy: boolean; note: string | null } | null = null
  let aboutBox: HTMLTextAreaElement | null = null // kept across redraws while editing, so what is typed and the cursor stay
  async function loadMyProfile(): Promise<void> {
    if (!d.me()) return
    const who = d.me()!
    try { const p = await loadFollowList(fetcher, who, PROFILE_KIND); if (d.me() === who) myProfile = p } catch { /* keeps what it had */ }
  }
  function aboutArea(): HTMLElement | null {
    const canEdit = d.signer?.state === 'connected', lang = d.lang()
    if (aboutEdit) {
      if (!aboutBox) {
        const box = aboutBox = h('textarea', { class: 'about-edit', rows: '5', maxlength: String(MAX_ABOUT_CHARS), 'aria-label': t(lang, 'aboutLabel') }) as HTMLTextAreaElement
        box.value = aboutEdit.text
        box.addEventListener('input', () => { if (aboutEdit) aboutEdit.text = box.value })
        setTimeout(() => { if (box.isConnected) box.focus() }, 0)
      } else if (aboutBox.value !== aboutEdit.text) aboutBox.value = aboutEdit.text
      const box = aboutBox
      box.disabled = aboutEdit.busy
      return h('div', { class: 'about-area' },
        box, aboutEdit.note ? h('p', { class: 'error', role: 'alert' }, aboutEdit.note) : null, h('p', { class: 'meta' }, t(lang, 'aboutPublic')),
        h('p', { class: 'buttons' }, h('button', { type: 'button', class: 'primary', ...(aboutEdit.busy || d.busy() ? { disabled: true } : {}), onClick: () => void saveAbout() }, t(lang, aboutEdit.busy ? 'aboutSaving' : 'aboutSave')), ' ', h('button', { type: 'button', class: 'link', ...(aboutEdit.busy ? { disabled: true } : {}), onClick: () => { aboutEdit = null; d.draw() } }, t(lang, 'cancel'))))
    }
    aboutBox = null
    const about = aboutOf(myProfile)
    if (!about && !canEdit) return null
    return h('div', { class: 'about-area' },
      about ? h('div', { class: 'about' }, renderContent(about, d.view())) : h('p', { class: 'meta' }, t(lang, myProfile === undefined ? 'aboutLoading' : 'aboutNone')),
      canEdit && myProfile ? h('p', { class: 'buttons' }, h('button', { type: 'button', onClick: () => { aboutEdit = { text: about, busy: false, note: null }; d.draw() } }, t(lang, 'aboutEditButton'))) : null)
  }
  async function saveAbout(): Promise<void> {
    const e = aboutEdit, signer = d.signer
    if (!e || e.busy || !d.me() || !signer || signer.state !== 'connected') return
    const who = d.me()!, text = e.text.replace(/\r\n/g, '\n').trim()
    e.busy = true; e.note = null; d.draw()
    fetcher.clear()
    let fresh: NostrEvent | null = null
    try { fresh = await loadFollowList(fetcher, who, PROFILE_KIND, { quick: false }) } catch { fresh = null } // every relay: a fast one with an old copy must not undo a recent change made elsewhere
    if (d.me() !== who || aboutEdit !== e) return
    e.busy = false
    if (!fresh) { e.note = t(d.lang(), 'aboutNoProfile'); return d.draw() } // never publish a profile from nothing: it would erase the real one
    if (myProfile && fresh.id !== myProfile.id) { myProfile = fresh; e.note = t(d.lang(), 'aboutChanged'); return d.draw() } // changed elsewhere meanwhile: look again before saving
    myProfile = fresh
    const template = aboutTemplate(fresh, text, d.nowSec())
    if (!template) { if (aboutOf(fresh) === text) { aboutEdit = null; d.say('info', t(d.lang(), 'aboutSame')) } else e.note = problemText(d.lang(), 'profile'); return d.draw() }
    aboutEdit = null
    if (await d.send(template, { profileBase: fresh })) {
      let confirmed = false
      for (const wait of d.verifyWaitsMs ?? [1500, 3000]) {
        await new Promise((r) => setTimeout(r, wait))
        try { fetcher.clear(); const after = await loadFollowList(fetcher, who, PROFILE_KIND); if (after) { myProfile = after; confirmed = aboutOf(after) === text } } catch { confirmed = false }
        if (confirmed) break
      }
      d.closeResultIfAllOk()
      d.say('info', t(d.lang(), confirmed ? 'aboutSaved' : 'aboutUnconfirmed'), confirmed ? undefined : 7000)
    } else aboutEdit = { ...e, text, busy: false }
    d.draw()
  }
  return {
    /** The text box while editing (the drawing gives it the focus back). */
    get box() { return aboutBox },
    loadMyProfile, aboutArea,
    /** Switching account: the next one's profile is read again, and no edit is left open. */
    reset: () => { myProfile = undefined; aboutEdit = null },
  }
}
