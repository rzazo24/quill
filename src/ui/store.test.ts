import { describe, expect, it } from 'vitest'
import { festiveOn, halloweenOn, inChristmasSeason, inHalloweenSeason, parseTheme, parseXmas } from './store.js'

describe('the Halloween theme: choice and season', () => {
  const day = (m: number, d: number) => new Date(2026, m - 1, d, 12)
  it('is in season from 24 October to 1 November, and not a day outside', () => {
    expect([day(10, 23), day(10, 24), day(10, 31), day(11, 1), day(11, 2), day(1, 15), day(7, 4)].map(inHalloweenSeason)).toEqual([false, true, true, true, false, false, false])
  })
  it('an explicit choice always wins over the season; without one the season decides', () => {
    expect(halloweenOn(null, day(10, 28))).toBe(true); expect(halloweenOn(null, day(3, 3))).toBe(false)
    expect(halloweenOn('default', day(10, 28))).toBe(false); expect(halloweenOn('halloween', day(3, 3))).toBe(true)
  })
  it('reads only what it knows from storage', () => {
    expect([parseTheme('halloween'), parseTheme('default'), parseTheme(null), parseTheme('x'), parseTheme('')]).toEqual(['halloween', 'default', null, null, null])
  })
})

describe('the Christmas theme: choice and season', () => {
  const day = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12)
  it('is in season from 1 December to 6 January', () => {
    expect([day(2026, 11, 30), day(2026, 12, 1), day(2026, 12, 31), day(2027, 1, 6), day(2027, 1, 7), day(2026, 10, 28)].map(inChristmasSeason)).toEqual([false, true, true, true, false, false])
  })
  it('one festive theme at a time: each follows its season, explicit choices win', () => {
    expect(festiveOn(null, null, day(2026, 12, 20))).toBe('christmas'); expect(festiveOn(null, null, day(2026, 10, 28))).toBe('halloween'); expect(festiveOn(null, null, day(2026, 3, 3))).toBeNull()
    expect(festiveOn(null, 'default', day(2026, 12, 20))).toBeNull(); expect(festiveOn(null, 'christmas', day(2026, 10, 28))).toBe('christmas')
    expect(festiveOn('halloween', null, day(2026, 12, 20))).toBe('halloween'); expect(festiveOn('default', null, day(2026, 12, 20))).toBe('christmas')
    expect([parseXmas('christmas'), parseXmas('default'), parseXmas(null), parseXmas('x')]).toEqual(['christmas', 'default', null, null])
  })
})
