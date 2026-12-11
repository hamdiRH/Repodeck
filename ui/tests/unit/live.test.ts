import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BASE_DELAY, MAX_DELAY, changed, msOf, nextDelay, tokenOf } from '../../src/live'

test('nextDelay keeps the base delay for a quick project and asks less often for a slow one', () => {
  assert.equal(nextDelay(40, 0), BASE_DELAY)
  assert.equal(nextDelay(0, 0), BASE_DELAY)
  assert.equal(nextDelay(NaN, 0), BASE_DELAY)
  assert.equal(nextDelay(2000, 0), 10000)
  assert.equal(nextDelay(60000, 0), MAX_DELAY)
})
test('nextDelay backs off after failures and stops growing', () => {
  assert.equal(nextDelay(0, 1), 2 * BASE_DELAY)
  assert.equal(nextDelay(0, 2), 4 * BASE_DELAY)
  assert.equal(nextDelay(0, 50), MAX_DELAY)
  assert.equal(nextDelay(0, -3), BASE_DELAY)
})
test('a change is only reported when both fingerprints exist and differ', () => {
  assert.equal(changed('a', 'b'), true)
  assert.equal(changed('a', 'a'), false)
  assert.equal(changed('', 'b'), false)
  assert.equal(changed('a', ''), false)
})
test('answers without a fingerprint are tolerated', () => {
  assert.equal(tokenOf({ token: 'abc' }), 'abc')
  assert.equal(tokenOf({}), '')
  assert.equal(tokenOf({ token: 5 }), '')
  assert.equal(msOf({ ms: 12 }), 12)
  assert.equal(msOf({ ms: 'x' }), 0)
})
