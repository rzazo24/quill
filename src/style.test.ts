import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('the styles of a thread', () => {
  // WebKit lays a nested grid out twice per level: a chain of 20 replies took 11 s on it, and a longer one froze the app on iPhone
  it('keep the box of a reply, which nests without limit, a plain block', () => {
    const rules = [...readFileSync('src/style.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1]!.split(',').some((s) => /\.reply(\[[^\]]*\])*\s*$/.test(s)))
    expect(rules.length).toBeGreaterThan(1)
    for (const [, selector, body] of rules) expect(body, selector).not.toMatch(/display\s*:/)
  })
})
