// Quill is meant to be light. This weighs what the build made, compressed as it travels, and fails above the limit: growing past it is a decision
// (raise the number here, saying why in the commit), never an oversight. Runs at the end of `npm run build`.
import { readdirSync, readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'

export const LIMITS_KB = { js: 220, css: 12 } // on 2026-12-30: 200 and 10

/** `files`: [name, contents]. All the scripts count together, so splitting the code does not get around the limit. */
export function weigh(files, limits = LIMITS_KB) {
  return Object.entries(limits).map(([ext, limit]) => {
    const kb = files.filter(([n]) => n.endsWith(`.${ext}`)).reduce((sum, [, data]) => sum + gzipSync(data).length, 0) / 1000
    return { ext, kb, limit, ok: kb > 0 && kb <= limit } // nothing found is not "light": the build is not where it was expected
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = new URL('../dist/assets/', import.meta.url)
  const rows = weigh(readdirSync(dir).map((n) => [n, readFileSync(new URL(n, dir))]))
  for (const r of rows) console.log(`${r.ok ? '✓' : '✗'} weight ${r.ext}: ${r.kb.toFixed(1)} of ${r.limit} kB (gzip)`)
  if (rows.some((r) => !r.ok)) { console.error('Too heavy (or nothing built). See scripts/weight.mjs before raising the limit.'); process.exit(1) }
}
