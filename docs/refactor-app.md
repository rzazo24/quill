# Splitting `src/ui/app.ts`

A pure refactor: same UI, same texts, same relay requests, same order of events. `app.ts` was 2,043 lines when this started (commit `d4b3e61`), almost all of it inside `startApp`, a single closure where every block reads and writes the same `let` variables. This note maps those blocks, what each shares, the order to take them out and the risks.

## Pattern

Each block becomes a factory in `src/ui/` (or `src/ui/controllers/`) that receives only what it uses (the fetcher, the publisher, `kv`, `draw`, getters such as `() => me`, `() => relays`) and returns its state and the actions the view needs. No shared "ctx" object holding all the state. `startApp` stays the place that wires them together and owns `draw()`.

Two things to keep in mind for every extraction:

- **Getters, not values.** Most blocks guard their async work with `if (me !== who) return`. The factory must read `me`/`session`/`relays` through a getter on every use, never capture the value at creation, or a sign-out or account switch in the middle stops being noticed.
- **Same call order.** Where a block calls `draw()` or `load()` between two assignments, the factory keeps exactly that order (several tests count draws or depend on what is on screen at a given tick).

## Map of `startApp`

Line numbers are those of `d4b3e61`.

| Lines | Block | State it owns | Shared state it reads or writes |
|---|---|---|---|
| 98–123 | `Route`, `parseRoute` (top level, pure) | — | — |
| 100–101 | `GUEST_CONTEXT`, `GUEST_SETTINGS` (top level, pure) | — | — |
| 126–131 | deps unpacking, `Delivery` | `delivery` | `publisher`, `kv` |
| 132–238 | preferences read from `kv` (`relays`, `font`, `reposts`, photos, outbox/inbox, avatars, feed mode, tags, scheme, themes, lang, settings, words, interests, `me`), `applyTheme`, `applyFont` | one `let` each | everything reads them; `view()`, `pageStamp()`, `draw()` |
| 137–150 | zap history (Settings) | `zapHistoryOpen`, `zapHistoryState` | `me`, `fetcher`, `nameKeys`, `draw` |
| 151–166 | Blossom servers of others / mine | `authorServers`, `photosOn`, `photoServer`, `myBlossom`, `blossomFor`, `blossomDraft` | `fetcher`, `me`, `send`, `say`, `draw` |
| 171–174, 496–501, 1748–1754 | names and pictures (`nameThem`, `nameKeys`, `needsProfile`) | `names`, `pictures`, `profileAsked` | `fetcher`, `signer`, `realAvatars` |
| 176–179, 1085–1088, 1149–1195 | NWC wallet and zaps | `nwcState`, `nwcError`, `zapFlow` | `me`, `kv`, `signer`, `fetcher`, `relays`, `zapMap`, `say`, `draw`, `load` |
| 195–198, 971–1043 | "Your notes, safe" (rescue) | `rescue`, `rescueLacking`, `rescueMissed`, `restoreNote`, `rescueSaving`, `rescueSaved` | `me`, `relays`, `published`, `publisher`, `deps.fetcher` (raw), `deps.saveFile`, `deps.verify`, `root` (in-place progress text), `draw` |
| 203–209, 1607–1665 | follow / mute flow | `followFlow`, `knownFollowing` | `session` (mutated), `signer`, `busy`, `send`, `result`, `say`, `load` |
| 210–213, 1807–1867 | profile `about` editor | `myProfile`, `aboutEdit`, `aboutBox` | `me`, `signer`, `send`, `result`, `busy`, `draw`; `drawNow` reads `aboutBox` for focus |
| 214, 1673–1696 | saved notes | `savedCache` | `me`, `kv`, `say`, `load`, `draw` |
| 216, 1667–1672, 1697–1709 | deleted notes, delete flow | `deletedCache`, `deleteConfirm` | `me`, `signer`, `send`, `result`, `load` |
| 218–220, 1710–1726 | share flow | `shareConfirm`, `shareable` | `engagement`, `rebar`, `send`, `result` |
| 240–270 | session, page, panes, signing state | `session`, `names`, `status`, `body`, `panes`, `run`, `shownRoute`, `connect`…`current` | nearly everything |
| 272–276, 503–529 | reach (numbers under the reader's notes) | `reachMap`, `reachAsked`, `reachAskedAt`, `reachWanted`, `reachTimer` | `me`, `session`, `ctx`, `nameKeys`, `load` |
| 277–341 | batched queues: article titles, other people's zaps, quoted notes | `articleTitles`, `zapMap`, `zapWanted`, `zapTimer`, `quotedMap`, `quoteWanted`, `quoteHints`, `quoteTimer` | `me`, `session`, `fetcher`, `ctx`, `settings`, `nameKeys`, `load` |
| 342–348 | background graph / engagement | `startBackground`, `backgroundRun` | set by `loadAccount`, cleared by `forgetAccount` |
| 349–365 | page cache, scroll keeping, drag tracking | `pageCache`, `restoreScroll`, `goToNote`, `barsLast`, `dragging`…`drawLater`, `askedLast`, `watched`, `loudLoad` | `draw`/`drawNow`, `load` |
| 367–415 | Mentions: seen marks, followers bookkeeping | `seenAt`, `markFrom`, `badge`, `knownFollowers`, `followersMark`, `followersSeen`, `lastVerify` | `kv`, `me`, `reachAsked*`, `queueReach` |
| 412 | `forgetAccount` | — | resets state of almost every block above |
| 417–428 | note actions, `view()` | — | reads ~30 variables from every block |
| 429–449 | "Same reply to many people", `ctx()` | `sameToMany`, `sprayLooked`, `sprayBusy` | `session`, `settings`, `fetcher`, `pageCache`, `load` |
| 452–494 | account loading | `ensuring` | `me`, `relays` (may adopt the published list), `session`, `published`, `engagement`, `startBackground`, `say`, `draw` |
| 531–562 | Pick of the day for guests, guest note | `guestPick`, `guestBody` | `run`, `me`, `pickOfDay`, `nameThem`, `threadView` |
| 564–704 | search page | `knownNotes`, `search*`, `tagSearch`, `tagFromHash`, timers | `session`, `me`, `names`, `ctx`, `settings`, `followedTags`, `toggleTag`, `deps.searchFetcher` |
| 706–906 | `buildContent`, `loadPane`, `loadWide`, feed cache, `load` | `paneJobs` | everything: the navigation core |
| 908–968 | late notes from the outbox | `lateNotes`, `latePending`, `lateWaiting` | `run`, `panes`, `shownRoute`, `detailKey`, `buildContent`, `root`, `draw` |
| 1045–1083 | `poll`, `checkNewNotes`, `checkUpdate` | `updateReady` | Mentions bookkeeping, `busy`, `feedMode`, `topUp` |
| 1089–1147 | AI translation (notes and draft) | `aiTo`, `aiCfg`, `aiState`, `aiError`, `translations`, `draftTr` | `kv`, `composer`, `review`, `retranslate`, `writeDraft`, `doReview`, `draw` |
| 1197–1213 | Pick of the day | `pickCache` | `lang`, `deps.pickSource` |
| 1215–1222 | `toTop`, `refresh` | — | clears ten caches, `session`, `loudLoad`; calls `load` |
| 1224–1275 | views: source card, follow panel, back link, trust, profile, thread | `trustMap` | `view`, `session`, `profileMode`, `followFlow`, `busy` |
| 1277–1307, 1365–1366 | preference changers (`change*`) | — | the preference `let`s, `kv`, `applyTheme`, `load`, `draw` |
| 1308–1328 | relay list (change, publish, add) | `relayError`, `probes`, `confirmingList` | `relays`, `published`, `send`, `refresh`, `deps.setRelays` |
| 1329–1364 | "Check my relays" | `relayReports`, `relayAsked`, `relayMine`, `relaySending`, `relayRemoveAsk` | `me`, `relays`, `fetcher`, `publisher`, `deps.checkRelay`, `draw`; removing calls `changeRelays` |
| 1368–1374, 1384–1436 | login, signer connection | `connect`, `connectOpen`, `bunkerText`, `linkOpen`, `lockedSaid` | `me`, `session`, `body`, `shownRoute`, `say`, `load` |
| 1376–1382, 1438–1467, 1727–1746 | flash messages, `send`, delivery ticks, `retry` | `flash`, `result`, `busy`, `step`, `signing`, `current` | `signer`, `publisher`, `kv`, `clientTag`, `sendInbox`, `relays`, `delivery`, `fetcher`, `draw` |
| 1469–1606 | composer: templates, drafts, photos, publish, react | `composer`, `review`, `followNamesAsked` | `send`, `result`, `engagement`, `rebar`, photos block, `load` |
| 1756–1806 | Me page: people lists, counts line, drafts card | — | `session`, followers bookkeeping, drafts, `startNote`/`startReply`/`startQuote` |
| 1869–2016 | `wideView`, `draw`, `drawNow` | — | every piece of state the screen shows |
| 2018–2041 | listeners and start-up | — | `dragging`, `goToNote`, `load`, `poll`, `tickDelivery`, `checkUpdate` |

## Order of extraction

From the most self-contained to the most entangled:

1. **Pure top-level code.** `Route` and `parseRoute` go to `src/ui/route.ts`; `app.ts` re-exports `parseRoute` (the tests and `main.ts` import it from `app.ts`, and it must stay visible there). The `parse*`/`save*` helpers for preferences already live in `src/ui/store.ts` and are pure: nothing to move. What is left of "preferences" in `startApp` is the `let` state they fill, which belongs to step 6. *(Done in this pass.)*
2. **"Check my relays"** (`createRelayCheck`): four variables, two actions, three callbacks for the page. It reads `me` and `relays` and asks the app to remove a relay. *(Done in this pass.)*
3. **"Your notes, safe"** (`createRescue`): six variables and six actions. Needs `me`, `relays`, `published`, `publisher`, the raw `deps.fetcher`, `deps.saveFile`, `deps.verify`, `root` (for the in-place progress text) and `draw`. `forgetAccount` resets it: the factory needs a `reset()`.
4. **Batched queues** (`createArticleTitles`, `createZapQueue`, `createQuoteQueue`): each owns a map, a wanted set and a timer. They need `me`, `session`, `fetcher`, `ctx`, `settings`, `nameKeys` and `load`. `refresh` and `forgetAccount` clear the maps: each needs a `clear()`, called at the same place as today.
5. **Publishing and retries** (`createPublishing`): `result`, `busy`, `step`, `signing`, `current`, `send`, `retry`, `tickDelivery`, the inbox extra. The hardest of the five: `result` and `busy` are read by `draw`, the composer, follow, delete, share, about and react; it should be the last of this list.

Steps 3 to 5 were done in the second pass. In step 5 the state (`result`, `busy`, `step`, `signing`, `current`) stays in `app.ts` and the controller reads and writes it through a small accessor: about 60 lines use `result`/`busy`, and it moves into the controller once the flows of step 7 have taken most of them.

## How to go on after that (proposal, not done)

6. **Preferences.** Done for **appearance** only (`createAppearance` in `ui/controllers/appearance.ts`: text size, scheme, festive themes, avatars, pictures by themselves, `applyTheme`/`applyFont`, their `change*`): the app reads them as `look.font`, `look.scheme`… The feed and filter preferences (`settings`, `words`, `interests`, `feedMode`, `followedTags`, `showReposts`, `readOutbox`, `sendInbox`, `clientTag`) are read in ~80 lines of `buildContent`, `load`, `view()` and the search: they go with the navigation core (step 10), not before, to avoid renaming them in lines that otherwise do not move.
7. **Small flows**, one each: AI translation, NWC and zaps, follow/mute, delete, share, about editor, saved notes, drafts, Blossom photos, zap history, trust. Each needs `send`/`result` from step 5.
8. **Mentions bookkeeping** and **reach**. Done in two controllers: `ui/controllers/reach.ts` (the numbers of the reader's notes) and `ui/controllers/mentions.ts` (seen marks, followers, `poll`, the badge). Building the Mentions page stays in `buildContent` (step 10) and moves the marks through accessors (`mentions.markFrom`, `mentions.followersMark`).
9. **Search page**. Done: `ui/controllers/search.ts` (`createSearch`) keeps the notes seen, the box, the filters, the #tag and network searches; it reads `names` and `followedTags` through getters, and `drawNow`/`wideView` place `search.page()` and give `search.input` the focus back.
10. **Navigation core** (`load`, `loadWide`, `loadPane`, `buildContent`, panes, page cache, late notes) and **`draw`/`drawNow`/`wideView`**: last. By then most state lives in the controllers, and what remains in `startApp` is the router and the renderer. Splitting `buildContent` by route (pick, saved, article, note, people, user, feeds) is the natural cut.

## Risks

- **Closures over mutable state.** Every block captures `let`s of `startApp`. Moving one means turning its reads into getters (`() => me`) and its writes into the block's own state; reading a value once at creation instead would silently break the "account switched meanwhile" guards (`if (me !== who) return`).
- **The order of `draw()`.** Several actions set two variables with a `draw()` in between (`runRelayCheck` draws the "checking" cards before the first query). A factory must call the same `draw` the same number of times in the same place: tests check what is on screen between ticks.
- **Timers.** The batched queues (`zapTimer` 300 ms, `quoteTimer` 150 ms, `reachTimer` 200 ms, the 150 ms delay of `queueReach`), the `say` timers, `drawLater`, the 5 s auto-close of the result card and the delivery ticks: their delays and what they read when they fire must not change.
- **`forgetAccount` and `refresh`.** They reset the state of nearly every block in one place. Each extracted block needs a `reset()`/`clear()` called from there, in the same order, or the next account sees the previous one's data.
- **`drawNow` reads state of many blocks** (`aboutBox`, `searchInput` for focus; `confirming*`, `shareConfirm`, `deleteConfirm`, `followFlow` for "forgotten questions"; `barsHidden`). These stay readable through the controllers' returned objects.
- **Bundle size.** Extra modules and factories add a little code. The ceiling for the whole effort is +1 KB of gzipped JS.
