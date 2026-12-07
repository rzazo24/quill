// Which view an address (the part after #) opens. Pure: no DOM, no state.
import { nip19 } from 'nostr-tools'
import { parseIdentity } from '../core/identity.js'
import { refs } from '../core/refs.js'

export type Route = { name: 'following' } | { name: 'search' } | { name: 'saved' } | { name: 'pick' } | { name: 'article'; naddr: string; pubkey: string; identifier: string; relays: string[] } | { name: 'mentions' } | { name: 'me' } | { name: 'settings'; focus?: 'filter' | 'relays' } | { name: 'help' } | { name: 'user'; pubkey: string } | { name: 'people'; list: 'following' | 'followers' } | { name: 'note'; id: string; from?: string }

export function parseRoute(hash: string): Route {
  const m = /^#\/note\/([^?]+)(?:\?from=([^&]*))?$/i.exec(hash)
  if (m) {
    const raw = m[1]!, from = /^[0-9a-f]{64}$/i.test(m[2] ?? '') ? m[2]!.toLowerCase() : undefined // the note this one was opened from (a quoted-note chip), if any
    const note = (id: string): Route => ({ name: 'note', id, ...(from && from !== id ? { from } : {}) })
    if (/^[0-9a-f]{64}$/i.test(raw)) return note(raw.toLowerCase())
    try {
      const d = nip19.decode(raw)
      if (d.type === 'note') return note(d.data)
      if (d.type === 'nevent') return note(d.data.id)
    } catch { /* not a note id */ }
  }
  const art = /^#\/article\/(naddr1[a-z0-9]+)$/i.exec(hash)
  if (art) { const p = refs(`nostr:${art[1]!.toLowerCase()}`)[0]; if (p?.type === 'article') return { name: 'article', naddr: p.naddr, pubkey: p.pubkey, identifier: p.identifier, relays: p.relays ?? [] } }
  if (hash === '#/me/saved') return { name: 'saved' }
  if (hash === '#/pick') return { name: 'pick' }
  if (hash === '#/me/following' || hash === '#/me/followers') return { name: 'people', list: hash === '#/me/following' ? 'following' : 'followers' }
  const u = /^#\/user\/(.+)$/.exec(hash)
  if (u) { const r = parseIdentity(decodeURIComponent(u[1]!)); if (r.ok) return { name: 'user', pubkey: r.pubkey } } // an account: its key in hex, npub or nprofile
  return hash === '#/search' || /^#\/tag\/[^/]+$/.test(hash) ? { name: 'search' } : hash === '#/mentions' ? { name: 'mentions' } : hash === '#/me' ? { name: 'me' } : hash === '#/help' ? { name: 'help' } : hash === '#/settings' ? { name: 'settings' } : hash === '#/settings/filter' ? { name: 'settings', focus: 'filter' } : hash === '#/settings/relays' ? { name: 'settings', focus: 'relays' } : { name: 'following' }
}
