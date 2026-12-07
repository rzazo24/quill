import { describe, expect, it } from 'vitest'
import { sprayersFrom } from './spray.js'
import { ev, pk } from './testutil.js'

describe('the same thing sent to many people', () => {
  const to = (who: string) => [['p', who]]
  it('counts the different people that got one same text, or one same link, and keeps the accounts at three or more', () => {
    const bot = pk('b'), person = pk('c')
    const events = [
      ...['1', '2', '3'].map((x) => ev(bot, `Claim your reward now https://scam.example/?ref=${x}`, { tags: to(pk(x)) })), // one site's front page with a ?ref= code, three people
      ev(person, 'gm', { tags: to(pk('1')) }), ev(person, 'gm', { tags: to(pk('2')) }), ev(person, 'gm', { tags: to(pk('3')) }), // manners, too short to count
      ev(person, 'great point about relays and outbox', { tags: to(pk('1')) }), ev(person, 'great point about relays and outbox', { tags: to(pk('1')) }), // twice to one person
    ]
    expect(sprayersFrom(events)).toEqual(new Map([[bot, 3]]))
  })
  it('one reply that tags everybody in a thread is one note, not many people', () => {
    const person = pk('d')
    expect(sprayersFrom([ev(person, 'False actually, it will not let you sign in with an nsec', { tags: [['p', pk('1')], ['p', pk('2')], ['p', pk('3')]] })])).toEqual(new Map())
  })
  it('the same picture or video in answer to many people is a meme, not an advert; different videos on one site are different pages', () => {
    const person = pk('e')
    expect(sprayersFrom([1, 2, 3, 4].map((i) => ev(person, 'https://blossom.example/abc.mp4', { tags: to(pk(String(i))) })))).toEqual(new Map())
    expect(sprayersFrom([1, 2, 3].map((i) => ev(person, `https://www.youtube.com/watch?v=${i}`, { tags: to(pk(String(i))) })))).toEqual(new Map())
  })
  it('a short thanks to many people is manners, not an advert; the same long sentence is', () => {
    const person = pk('f')
    expect(sprayersFrom([1, 2, 3].map((i) => ev(person, 'Thank you so much!', { tags: to(pk(String(i))) })))).toEqual(new Map())
    expect(sprayersFrom([1, 2, 3].map((i) => ev(person, 'Join our new community today and get the welcome bonus for free', { tags: to(pk(String(i))) })))).toEqual(new Map([[person, 3]]))
  })
  it('a site\'s front page counts only with a query string: sharing one\'s own website is fine, a ?ref= link to it is not', () => {
    const person = pk('g')
    expect(sprayersFrom([1, 2, 3].map((i) => ev(person, 'more at https://myblog.example/', { tags: to(pk(String(i))) })))).toEqual(new Map())
    expect(sprayersFrom([1, 2, 3].map((i) => ev(person, `claim https://airdrop.example/?ref=${i}`, { tags: to(pk(String(i))) })))).toEqual(new Map([[person, 3]]))
    expect(sprayersFrom([1, 2, 3].map((i) => ev(person, 'read https://myblog.example/post-1', { tags: to(pk(String(i))) })))).toEqual(new Map([[person, 3]])) // a page with a path: as before
  })
  it('a note to nobody, or only to oneself, does not count', () => {
    const bot = pk('b')
    expect(sprayersFrom([1, 2, 3, 4].map(() => ev(bot, 'buy my coin now at a great price today', { tags: [['p', bot]] })))).toEqual(new Map())
  })
})
