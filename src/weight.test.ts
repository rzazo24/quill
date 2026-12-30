import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain script of the build, without types
import { LIMITS_KB, weigh } from '../scripts/weight.mjs'

describe('the weight limit of the build', () => {
  const one = (files: [string, Buffer][]) => (weigh(files, { js: 10 }) as { kb: number; ok: boolean }[])[0]!
  it('passes under the limit and fails over it, counting all the scripts together', () => {
    expect(one([['a.js', randomBytes(6000)], ['b.css', randomBytes(9000)]]).ok).toBe(true)
    expect(one([['a.js', randomBytes(6000)], ['b.js', randomBytes(6000)]]).ok).toBe(false)
  })
  it('weighs what travels (compressed), and an empty build is a failure, not a light one', () => {
    expect(one([['a.js', Buffer.alloc(900_000)]]).kb).toBeLessThan(2); expect(one([]).ok).toBe(false)
  })
  it('has a limit for scripts and styles', () => expect(Object.keys(LIMITS_KB).sort()).toEqual(['css', 'js']))
})
