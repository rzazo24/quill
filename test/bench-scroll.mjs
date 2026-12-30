// How smooth Feeds is while scrolling, on a phone-sized page with the processor slowed down. Invented notes from a pretend relay inside the browser: no
// network, no real people, the same feed every time, so two versions can be compared ON THE SAME MACHINE (the numbers of another one do not compare,
// and Chromium is not Safari). Usage: npm run build && npm run bench:scroll [-- <slowdown, 4>] [<rounds, 3>]
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'
import { finalizeEvent, getPublicKey } from 'nostr-tools'

const SLOW = Number(process.argv[2] ?? 4), ROUNDS = Number(process.argv[3] ?? 3), PORT = 4175, RELAY = 'wss://demo.relay.example'
const sk = (n) => new Uint8Array(createHash('sha256').update(`quill-bench:${n}`).digest())
const people = Array.from({ length: 40 }, (_, i) => ({ sk: sk(i), pk: getPublicKey(sk(i)), name: `Person ${i}` })), me = people[0]
const now = Math.floor(Date.now() / 1000)
const sign = (p, kind, content, tags, at) => finalizeEvent({ kind, content, tags, created_at: at }, p.sk)
const words = 'relay note filter quiet morning coffee client signature network people follow thread answer simple light text reading write'.split(' ')
const text = (i) => Array.from({ length: 8 + ((i * 37) % 90) }, (_, k) => words[(i * 7 + k * (3 + (i % 5))) % words.length]).join(' ') + (i % 6 === 0 ? `\n\nhttps://example.com/article-${i}` : '') + (i % 9 === 0 ? ' #nostr' : '') + ` ${i}`
const events = [...people.map((p) => sign(p, 0, JSON.stringify({ name: p.name }), [], now - 9e5)), sign(me, 3, '', people.slice(1).map((p) => ['p', p.pk]), now - 8e5)]
const roots = Array.from({ length: 100 }, (_, i) => sign(people[1 + (i % 39)], 1, text(i), [], now - 60 - i * 200))
const replies = Array.from({ length: 100 }, (_, i) => sign(people[1 + ((i * 5) % 39)], 1, text(i + 100), [['e', roots[(i * 3) % 100].id, '', 'root'], ['p', roots[(i * 3) % 100].pubkey]], now - 90 - i * 190))
const reactions = roots.flatMap((r, i) => Array.from({ length: i % 8 }, (_, k) => sign(people[1 + ((i + k * 3) % 39)], 7, k % 2 ? '+' : '🔥', [['e', r.id], ['p', r.pubkey]], now - 50)))
events.push(...roots, ...replies, ...reactions)

const matches = (f, e) => (!f.ids || f.ids.includes(e.id)) && (!f.kinds || f.kinds.includes(e.kind)) && (!f.authors || f.authors.includes(e.pubkey)) && (!f.since || e.created_at >= f.since) && (!f.until || e.created_at <= f.until)
  && Object.entries(f).every(([k, v]) => !k.startsWith('#') || e.tags.some((t) => t[0] === k.slice(1) && v.includes(t[1])))
const serve = (ws) => ws.onMessage((raw) => {
  const m = JSON.parse(String(raw)); if (m[0] !== 'REQ') return
  for (const f of m.slice(2)) events.filter((e) => matches(f, e)).sort((a, b) => b.created_at - a.created_at).slice(0, f.limit ?? 500).forEach((e) => ws.send(JSON.stringify(['EVENT', m[1], e])))
  ws.send(JSON.stringify(['EOSE', m[1]]))
})

const srv = spawn('node', ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
for (let i = 0; i < 40; i++) { try { if ((await fetch(`http://localhost:${PORT}/`)).ok) break } catch { /* not up yet */ } await wait(250) }
const browser = await chromium.launch(), all = {}
try {
  for (let round = 1; round <= ROUNDS; round++) for (const withReplies of [false, true]) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }), p = await ctx.newPage(), cdp = await ctx.newCDPSession(p)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOW })
    await p.routeWebSocket(`${RELAY}/`, serve)
    await p.addInitScript(({ me, relay, replies }) => {
      localStorage.setItem('me', me); localStorage.setItem('lang', 'en'); localStorage.setItem('relays', JSON.stringify([relay])); if (replies) localStorage.setItem('replies', '1')
      window.__long = []; new PerformanceObserver((l) => window.__long.push(...l.getEntries().map((e) => e.duration))).observe({ type: 'longtask' })
    }, { me: me.pk, relay: RELAY, replies: withReplies })
    const t0 = Date.now(); await p.goto(`http://localhost:${PORT}/#/`, { waitUntil: 'domcontentloaded' })
    await p.waitForSelector('article.note', { timeout: 60000 }); const shown = Date.now() - t0
    await wait(4000)
    const trace = [], finished = new Promise((r) => cdp.once('Tracing.tracingComplete', r)); cdp.on('Tracing.dataCollected', (d) => trace.push(...d.value))
    await cdp.send('Tracing.start', { categories: 'cc,benchmark', transferMode: 'ReportEvents' })
    await p.evaluate(() => { window.__long.length = 0; window.__gaps = []; let last = performance.now(); const tick = (t) => { window.__gaps.push(t - last); last = t; window.__raf = requestAnimationFrame(tick) }; window.__raf = requestAnimationFrame((t) => { last = t; window.__raf = requestAnimationFrame(tick) }) })
    const distance = 20000 // the next pages of notes are built on the way down, as for a reader
    await cdp.send('Input.synthesizeScrollGesture', { x: 195, y: 500, yDistance: -distance, speed: 3000, gestureSourceType: 'mouse' }) // moved step by step like a hand does, not a jump (the pretend finger does not reach the page here)
    const got = await p.evaluate(() => { cancelAnimationFrame(window.__raf); return { gaps: window.__gaps, long: window.__long, top: document.querySelector('main.view').scrollTop, notes: document.querySelectorAll('main.view article.note').length, nodes: document.querySelectorAll('*').length } })
    await cdp.send('Tracing.end'); await finished
    // the frames the reader sees while the page moves: the browser scrolls apart from the page's own code, so that code can be busy without a stutter
    const seen = trace.filter((e) => e.name === 'PipelineReporter' && e.ph === 'b').map((e) => e.args?.chrome_frame_reporter ?? e.args?.frame_reporter).filter((f) => f && f.scroll_state !== 'SCROLL_NONE' && f.state !== 'STATE_NO_UPDATE_DESIRED')
    if (seen.length < 50) throw new Error(`only ${seen.length} scrolling frames in the trace: this Chromium reports them differently`)
    if (got.top < distance * 0.5) throw new Error(`the page did not scroll (${got.top} of ${distance})`)
    const g = [...got.gaps].sort((a, b) => a - b)
    const r = { scrollFrames: seen.length, dropped: seen.filter((f) => f.state === 'STATE_DROPPED').length, onPage: seen.filter((f) => f.scroll_state === 'SCROLL_MAIN_THREAD').length, shown, notes: got.notes, nodes: got.nodes, worst: g.at(-1), late: 100 * g.filter((x) => x > 25).length / g.length, long: got.long.length }
    ;(all[withReplies ? 'with replies' : 'notes only'] ??= []).push(r)
    await ctx.close()
  }
} finally { await browser.close(); srv.kill() }
const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]
console.log(`processor slowed ${SLOW}x, median of ${ROUNDS} rounds \n  scrolling = what the reader sees: dropped, or waiting for the page's own code (both should be 0)\n  code = how busy that code is: late frames (over 25 ms), long tasks (over 50 ms); a stutter only if the scrolling ever has to wait for it`)
for (const [name, rs] of Object.entries(all)) { const m = (k) => median(rs.map((r) => r[k])); console.log(`${name}: first note ${m('shown')} ms | ${m('notes')} notes, ${m('nodes')} elements | scrolling: ${m('scrollFrames')} frames, ${m('dropped')} dropped, ${m('onPage')} waiting for the code | code: worst ${m('worst').toFixed(0)} ms, late ${m('late').toFixed(1)} %, long tasks ${m('long')}`) }
