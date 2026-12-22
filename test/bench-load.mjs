// What a visit costs: bytes and events received from the relays, by kind, and when the last follow list and profile arrived. Each round opens a clean
// browser once (first visit) and then again with what it kept (later visits). Usage: node test/bench-load.mjs <public key in hex> [rounds] (needs `npm run build`)
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
const ME = process.argv[2], ROUNDS = Number(process.argv[3] ?? 2)
if (!/^[0-9a-f]{64}$/i.test(ME ?? '')) { console.error('usage: node test/bench-load.mjs <public key in hex> [rounds]'); process.exit(2) }
const srv = spawn('node', ['node_modules/vite/bin/vite.js', 'preview', '--port', '4173', '--strictPort'], { stdio: 'ignore' })
for (let i = 0; i < 40; i++) { try { if ((await fetch('http://localhost:4173/')).ok) break } catch {} await new Promise((r) => setTimeout(r, 250)) }
const b = await chromium.launch()
async function visit(c, label) {
  const p = await c.newPage(), by = {}; let total = 0, t0 = Date.now()
  p.on('websocket', (ws) => ws.on('framereceived', ({ payload }) => {
    const s = String(payload); total += s.length
    const k = s.startsWith('["EVENT"') ? (() => { try { return JSON.parse(s)[2].kind } catch { return '?' } })() : 'other'
    const e = (by[k] ??= { n: 0, bytes: 0, last: 0 }); e.n++; e.bytes += s.length; e.last = Date.now() - t0
  }))
  await p.addInitScript((me) => { localStorage.setItem('me', me); localStorage.setItem('lang', 'es') }, ME)
  t0 = Date.now(); await p.goto('http://localhost:4173/', { waitUntil: 'domcontentloaded' })
  await p.waitForSelector('.summary, .note', { timeout: 40000 }).catch(() => {}); const shown = Date.now() - t0
  await new Promise((r) => setTimeout(r, 25000 - (Date.now() - t0)))
  const marks = await p.evaluate(() => Object.fromEntries(performance.getEntriesByType('mark').map((m) => [m.name, Math.round(m.startTime)])))
  const kb = (n) => `${Math.round(n / 1024)} KB`, k = (x) => (by[x] ? `${by[x].n} ev, ${kb(by[x].bytes)}, last ${by[x].last} ms` : 'none')
  console.log(`${label}: shown ${shown} ms | total ${kb(total)} | follow lists: ${k(3)} | profiles: ${k(0)} | marks ${JSON.stringify(marks)}`)
  await p.close()
}
for (let r = 1; r <= ROUNDS; r++) {
  const c = await b.newContext({ viewport: { width: 390, height: 844 } })
  await visit(c, `round ${r} first`); await visit(c, `round ${r} again`); await visit(c, `round ${r} third`)
  await c.close()
}
await b.close(); srv.kill()
