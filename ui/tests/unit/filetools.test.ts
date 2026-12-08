import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FILE_TABS, blameRows, parseBlame, parseFileLog, parseFileText, textLines } from '../../src/filetools'

test('parseFileText reads the answer and survives a damaged one', () => {
  assert.deepEqual(parseFileText({ file: { text: 'a\n', binary: false, cut: true } }), { text: 'a\n', binary: false, cut: true })
  assert.deepEqual(parseFileText({ file: { binary: true } }), { text: '', binary: true, cut: false })
  assert.deepEqual(parseFileText(null), { text: '', binary: false, cut: false })
  assert.deepEqual(parseFileText({ file: { text: 5 } }), { text: '', binary: false, cut: false })
})

test('parseBlame keeps good lines and drops damaged ones', () => {
  const r = parseBlame({ blame: [{ n: 1, hash: 'a1', author: 'bob', date: 'd', summary: 's', text: 'x' }, { n: 0, text: 'bad' }, 7, null, { n: 2, hash: '', text: 'y' }], cut: true })
  assert.equal(r.lines.length, 2)
  assert.equal(r.lines[1]?.hash, '')
  assert.equal(r.cut, true)
  assert.deepEqual(parseBlame(undefined), { lines: [], cut: false })
})

test('blameRows marks the first line of each run from one commit', () => {
  const l = (n: number, hash: string) => ({ n, hash, author: '', date: '', summary: '', text: '' })
  assert.deepEqual(blameRows([l(1, 'a'), l(2, 'a'), l(3, 'b'), l(4, 'a'), l(5, '')]).map((r) => r.first), [true, false, true, true, true])
  assert.deepEqual(blameRows([]), [])
})

test('parseFileLog keeps commits with a hash', () => {
  const list = parseFileLog({ log: [{ hash: 'h1', author: 'bob', date: 'd', subject: 'Fix' }, { subject: 'no hash' }, 'x'] })
  assert.equal(list.length, 1)
  assert.equal(list[0]?.subject, 'Fix')
  assert.deepEqual(parseFileLog({}), [])
})

test('textLines splits a file without an extra empty last line and without carriage returns', () => {
  assert.deepEqual(textLines('a\nb\n'), ['a', 'b'])
  assert.deepEqual(textLines('a\r\nb'), ['a', 'b'])
  assert.deepEqual(textLines(''), [])
  assert.deepEqual(textLines('\n\n'), ['', ''])
})

test('there are four tabs and Diff is first', () => {
  assert.deepEqual(FILE_TABS, ['diff', 'file', 'blame', 'history'])
})
