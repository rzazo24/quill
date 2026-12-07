// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import type { RelayReport } from '../net/relaycheck.js'
import { h } from './dom.js'
import { renderRelayCheck } from './relaycheck-ui.js'

const url = 'wss://lacks.example'
const report = (write: RelayReport['write']): RelayReport => ({ url, openMs: 50, info: null, newestAge: 10, holds: { found: 1, of: 3 }, held: ['a'], write })
const page = (write: RelayReport['write']) => renderRelayCheck({ lang: 'en', relays: [url], reports: new Map([[url, report(write)]]), asked: 3, nowMs: 0, onRun: () => {}, onSendMissing: () => {}, back: h('a', {}) })
const sendButton = (el: HTMLElement) => [...el.querySelectorAll('button')].find((b) => b.textContent!.startsWith('Send it the'))

describe('sending a relay the notes it lacks', () => {
  it('is offered when the relay takes writes, or when its write test told nothing', () => {
    expect(sendButton(page({ state: 'accepted' }))!.textContent).toBe('Send it the 2 it lacks')
    expect(sendButton(page(null))).toBeTruthy()
  })
  it('is not offered when the relay refused the write test or never answered it: sending would fail the same way', () => {
    expect(sendButton(page({ state: 'refused', reason: 'blocked: not in our web of trust' }))).toBeUndefined()
    expect(sendButton(page({ state: 'silent' }))).toBeUndefined()
  })
})
