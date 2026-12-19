import { test } from 'node:test'
import assert from 'node:assert/strict'
import { notesLine, parseProgress, percentOf, sizeLine, sizeMb } from '../../src/api/update'

test('progress: only an active download with a size counts, and done never passes the total', () => {
  assert.equal(parseProgress(null), null)
  assert.equal(parseProgress({ active: false, done: 5, total: 10 }), null)
  assert.equal(parseProgress({ active: true, done: 5, total: 0 }), null)
  assert.deepEqual(parseProgress({ active: true, done: 5, total: 10 }), { done: 5, total: 10 })
  assert.deepEqual(parseProgress({ active: true, done: 50, total: 10 }), { done: 10, total: 10 })
  assert.deepEqual(parseProgress({ active: true, done: -3, total: 10 }), { done: 0, total: 10 })
})

test('percent is a whole number from 0 to 100', () => {
  assert.equal(percentOf({ done: 0, total: 0 }), 0)
  assert.equal(percentOf({ done: 1, total: 3 }), 33)
  assert.equal(percentOf({ done: 3, total: 3 }), 100)
})

test('size line shows MB with one decimal, and KB for a small file', () => {
  assert.equal(sizeLine({ done: 12373196, total: 19293798 }), '11.8 of 18.4 MB')
  assert.equal(sizeLine({ done: 2048, total: 5120 }), '2 of 5 KB')
  assert.equal(sizeMb(19293798), '18.4 MB')
  assert.equal(sizeMb(5), '1 KB')
})

test('notes line drops marks and is cut to one short line', () => {
  assert.equal(notesLine(undefined), '')
  assert.equal(notesLine('## Faster\n\n* **Scan** is `quick`'), 'Faster Scan is quick')
  const long = notesLine('word '.repeat(100))
  assert.ok(long.length <= 160 && long.endsWith('…'))
})
