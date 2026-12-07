// Following or unfollowing, muting or unmuting: the newest list is read right before, checked against what the reader was seen to have (a list that
// looks wrong is refused, not overwritten), shown as exactly what will change, read AGAIN right before signing, and looked for afterwards. The account,
// its session (whose lists change here), "busy" and the publishing are the app's: they come in through getters and callbacks.
import type { Event as NostrEvent } from 'nostr-tools'
import { followPubkeys, followTemplate, listKindOf, MUTE_LIST_KIND, type FollowAction } from '../../core/follow.js'
import { parseKnown } from '../../data/activity.js'
import { addBackup, checkBase, loadFollowList, parseBackups } from '../../data/followlist.js'
import type { Session } from '../../data/session.js'
import type { Fetcher } from '../../net/fetcher.js'
import type { SignerApi } from '../../sign/pipeline.js'
import { checkTemplate, type Template } from '../../sign/policy.js'
import { problemText, t, type Lang } from '../i18n.js'
import type { FollowPanel } from '../sign-ui.js'
import { safeGet, safeSet, type KV } from '../store.js'

type FollowFlow = { stage: 'checking'; pubkey: string; action: FollowAction } | { stage: 'confirm'; pubkey: string; action: FollowAction; base: NostrEvent | null; changed: boolean } | { stage: 'refuse'; pubkey: string; action: FollowAction; why: 'none' | 'shrunk'; known: number; found: number; base: NostrEvent | null }

export interface FollowDeps {
  kv?: KV
  signer?: SignerApi
  fetcher: Fetcher & { clear(): void }
  me: () => string | null
  session: () => Session | null
  busy: () => boolean
  lang: () => Lang
  nowSec: () => number
  nameOf: (pubkey: string) => string
  say: (kind: 'info' | 'error', text: string, ms?: number) => void
  draw: () => void
  load: () => void
  send: (template: Template, opts: { followBase?: NostrEvent | null; me?: string }) => Promise<boolean>
  /** The publishing card closes when every relay took the list (the notice says the rest). */
  closeResultIfAllOk: () => void
  verifyWaitsMs?: number[]
}

export function createFollow(d: FollowDeps) {
  const kv = d.kv, fetcher = d.fetcher
  // following: the list as the reader was seen to have it (a new list is refused if the one found lacks many of these), and the panel in progress
  const followingKey = () => `following:${d.me()}`
  let knownFollowing: Set<string> | null = null
  const loadKnownFollowing = () => { knownFollowing ??= parseKnown(safeGet(kv, followingKey())); return knownFollowing }
  const saveKnownFollowing = (s: Set<string>) => { knownFollowing = s; safeSet(kv, followingKey(), JSON.stringify([...s])) }
  let followFlow: FollowFlow | null = null
  /** What the sign area shows of a follow / unfollow in progress. */
  function followPanel(): FollowPanel | null {
    const f = followFlow
    if (!f) return null
    if (f.stage === 'checking') return { stage: 'checking', action: f.action }
    if (f.stage === 'refuse') return { stage: 'refuse', action: f.action, why: f.why, known: f.known, found: f.found }
    const before = f.base ? followPubkeys(f.base).length : 0
    return { stage: 'confirm', who: d.nameOf(f.pubkey), action: f.action, before, after: before + (f.action === 'follow' || f.action === 'mute' ? 1 : -1), changed: f.changed }
  }
  const sameFollows = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((k) => b.has(k))
  /** What the reader was seen to have in a list: their follows (kept on the device), or their mutes (as read when the account was loaded). */
  const knownOf = (kind: number): ReadonlySet<string> | null => (kind === MUTE_LIST_KIND ? d.session()?.muted ?? null : loadKnownFollowing())
  /** Following or unfollowing (and muting or unmuting: the same care, another list): read the newest list NOW, check it looks like the list the reader has been seen to have, and show exactly what will change. */
  async function startFollow(pubkey: string, action: FollowAction): Promise<void> {
    const signer = d.signer, me = d.me()
    if (!signer || signer.state !== 'connected' || d.busy() || !me || pubkey === me) return
    followFlow = { stage: 'checking', pubkey, action }; d.draw()
    fetcher.clear()
    const kind = listKindOf(action), muting = kind === MUTE_LIST_KIND
    let base: NostrEvent | null = null
    try { base = await loadFollowList(fetcher, me, kind) } catch { base = null }
    if (!followFlow || followFlow.stage !== 'checking') return // cancelled meanwhile
    const verdict = checkBase(base, knownOf(kind), muting)
    if (!verdict.ok) { followFlow = { stage: 'refuse', pubkey, action, why: verdict.why, known: verdict.known, found: verdict.found, base }; return d.draw() }
    if (!followTemplate(base, pubkey, action, d.nowSec(), d.me()!)) { followFlow = null; d.say('info', t(d.lang(), muting ? (action === 'mute' ? 'profileMuted' : 'profileNotMuted') : action === 'follow' ? 'profileFollowed' : 'profileNotFollowed')); return d.draw() } // already so
    followFlow = { stage: 'confirm', pubkey, action, base, changed: false }; d.draw()
  }
  /** The reader says the list they have now is the right one (they removed many accounts on purpose): it becomes the reference, and the change goes on. */
  function acceptList(): void {
    const f = followFlow
    if (!f || f.stage !== 'refuse' || !f.base) return
    if (listKindOf(f.action) === MUTE_LIST_KIND) { const session = d.session(); if (session) session.muted = new Set(followPubkeys(f.base)) } else saveKnownFollowing(new Set(followPubkeys(f.base)))
    void startFollow(f.pubkey, f.action)
  }
  async function confirmFollow(): Promise<void> {
    const f = followFlow, signer = d.signer
    if (!f || f.stage !== 'confirm' || !d.me() || !signer || signer.state !== 'connected') return
    // the list is read AGAIN right before signing: if it changed meanwhile (another app), the reader sees the new numbers and confirms again
    fetcher.clear()
    const kind = listKindOf(f.action), muting = kind === MUTE_LIST_KIND
    let fresh: NostrEvent | null = null
    try { fresh = await loadFollowList(fetcher, d.me()!, kind) } catch { fresh = null }
    if (!followFlow || followFlow.stage !== 'confirm') return
    const verdict = checkBase(fresh, knownOf(kind), muting)
    if (!verdict.ok) { followFlow = { stage: 'refuse', pubkey: f.pubkey, action: f.action, why: verdict.why, known: verdict.known, found: verdict.found, base: fresh }; return d.draw() }
    if ((fresh?.id ?? null) !== (f.base?.id ?? null)) { followFlow = { ...f, base: fresh, changed: true }; return d.draw() }
    const template = followTemplate(fresh, f.pubkey, f.action, d.nowSec(), d.me()!)
    const problem = template ? checkTemplate(template, { followBase: fresh, me: d.me()! }) : 'follow'
    if (!template || problem) { followFlow = null; d.say('error', problemText(d.lang(), problem ?? 'follow')); return d.draw() }
    followFlow = null
    if (!muting) safeSet(kv, `followbackup:${d.me()}`, JSON.stringify(addBackup(parseBackups(safeGet(kv, `followbackup:${d.me()}`)), fresh!))) // a copy of the list as it was, kept on this device
    if (await d.send(template, { followBase: fresh, me: d.me()! })) {
      const next = new Set(followPubkeys({ tags: template.tags }))
      if (muting) d.session()!.muted = next; else { d.session()!.follows = next; saveKnownFollowing(next) }
      const name = d.nameOf(f.pubkey)
      // the relays take a moment to show a new list: look again a couple of times before saying they do not
      let confirmed = false
      for (const wait of d.verifyWaitsMs ?? [1500, 3000]) {
        await new Promise((r) => setTimeout(r, wait))
        try { fetcher.clear(); const after = await loadFollowList(fetcher, d.me()!, kind); confirmed = !!after && sameFollows(new Set(followPubkeys(after)), next) } catch { confirmed = false }
        if (confirmed) break
      }
      d.closeResultIfAllOk()
      d.say('info', confirmed ? t(d.lang(), `${f.action}Done` as 'followDone', { who: name }) : t(d.lang(), 'followUnconfirmed'), confirmed ? undefined : 7000)
      d.draw(); d.load() // the feed and the counts follow the new list
      return
    }
    d.draw()
  }
  return {
    get flow() { return followFlow }, cancel: () => { followFlow = null },
    followPanel, startFollow, acceptList, confirmFollow, loadKnownFollowing, saveKnownFollowing,
    /** Switching account: no follow in progress, and the known list is read again for the next one. */
    reset: () => { followFlow = null; knownFollowing = null },
  }
}
