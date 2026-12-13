import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nextOnline } from '../../src/online'

test('going offline remembers when, staying offline keeps that time, coming back clears it', () => {
  const on = { online: true, since: null }
  const off = nextOnline(on, false, 1000)
  assert.deepEqual(off, { online: false, since: 1000 })
  assert.deepEqual(nextOnline(off, false, 5000), { online: false, since: 1000 })
  assert.deepEqual(nextOnline(off, true, 9000), { online: true, since: null })
  assert.deepEqual(nextOnline(on, true, 9000), on)
})
