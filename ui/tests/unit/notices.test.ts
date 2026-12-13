import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ago, loginSignal, noticeTarget, parseNotices } from '../../src/notices'

test('a notice list is read from the engine answer, and anything else is an empty list', () => {
  const l = parseNotices({ notices: [
    { id: 'a', kind: 'warn', key: 'behind', title: '2 projects are behind', text: 'api, web', at: 5, read: false },
    { id: 'b', kind: 'weird', title: 'x', read: true },
    { nope: 1 },
  ], paused: true })
  assert.equal(l.items.length, 2)
  assert.equal(l.unread, 1)
  assert.equal(l.paused, true)
  assert.equal(l.items[1]!.kind, 'info')
  for (const bad of [null, undefined, 'x', {}, { notices: 'no' }, { profiles: [] }]) {
    assert.deepEqual(parseNotices(bad), { items: [], unread: 0, paused: false })
  }
})

test('a notice leads to the screen where the problem is solved', () => {
  assert.equal(noticeTarget({ key: 'behind' }), '/projects')
  assert.equal(noticeTarget({ key: 'update:0.6.0' }), '/settings')
  assert.equal(noticeTarget({ key: 'login:a1' }), '/accounts')
  assert.equal(noticeTarget({ key: '' }), null)
})

test('time ago counts in now, minutes, hours and days', () => {
  const now = 10_000_000_000
  assert.deepEqual(ago(now - 5_000, now), { unit: 'now', n: 0 })
  assert.deepEqual(ago(now + 5_000, now), { unit: 'now', n: 0 })
  assert.deepEqual(ago(now - 4 * 60_000, now), { unit: 'min', n: 4 })
  assert.deepEqual(ago(now - 3 * 3_600_000, now), { unit: 'hour', n: 3 })
  assert.deepEqual(ago(now - 2 * 86_400_000, now), { unit: 'day', n: 2 })
})

test('only a bad or missing login is reported to the notice list', () => {
  assert.deepEqual(loginSignal('a1', 'bad'), { kind: 'danger', key: 'login:a1' })
  assert.deepEqual(loginSignal('a1', 'warn'), { kind: 'warn', key: 'login:a1' })
  assert.equal(loginSignal('a1', 'ok'), null)
  assert.equal(loginSignal('a1', 'unknown'), null)
})
