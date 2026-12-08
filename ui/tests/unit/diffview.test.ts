import { test } from 'node:test'
import assert from 'node:assert/strict'
import { changeStarts, chosenIn, hunkText, parseDiff, parseMode, pickKey, rowChanged, splitChanged, splitRows, stepChange } from '../../src/diffview'

const SAMPLE = 'diff --git a/x b/x\nindex 1..2 100644\n--- a/x\n+++ b/x\n@@ -1,4 +1,5 @@\n one\n-two\n-three\n+TWO\n+THREE\n+THREE B\n four\n@@ -20 +21 @@\n-old\n+new\n\\ No newline at end of file\n'

test('parseDiff numbers the lines of each side and keeps the header apart', () => {
  const d = parseDiff(SAMPLE)
  assert.equal(d.meta.length, 4)
  assert.equal(d.binary, false)
  const k = d.rows.map((r) => `${r.kind}:${r.old ?? '-'}:${r.new ?? '-'}`)
  assert.deepEqual(k, ['hunk:-:-', 'ctx:1:1', 'del:2:-', 'del:3:-', 'add:-:2', 'add:-:3', 'add:-:4', 'ctx:4:5', 'hunk:-:-', 'del:20:-', 'add:-:21', 'note:-:-'])
  assert.equal(d.rows[2]?.text, 'two')
})

test('parseDiff knows a binary file and an empty diff', () => {
  assert.equal(parseDiff('diff --git a/i.png b/i.png\nBinary files a/i.png and b/i.png differ\n').binary, true)
  assert.deepEqual(parseDiff('').rows, [])
})

test('parseDiff cuts very long output', () => {
  const big = '@@ -1,5000 +1,5000 @@\n' + '+x\n'.repeat(5000)
  const d = parseDiff(big, 100)
  assert.equal(d.rows.length, 100)
  assert.equal(d.cut, true)
  assert.equal(parseDiff(SAMPLE, 100).cut, false)
})

test('splitRows puts removed lines beside the added lines that replace them', () => {
  const s = splitRows(parseDiff(SAMPLE).rows)
  const shape = s.map((r) => (r.span ? 'span' : `${r.left?.kind ?? '_'}|${r.right?.kind ?? '_'}`))
  assert.deepEqual(shape, ['span', 'ctx|ctx', 'del|add', 'del|add', '_|add', 'ctx|ctx', 'span', 'del|add', 'span'])
  assert.equal(s[2]?.left?.text, 'two')
  assert.equal(s[2]?.right?.text, 'TWO')
})

test('changeStarts finds each block of changes, in both views', () => {
  const rows = parseDiff(SAMPLE).rows
  assert.deepEqual(changeStarts(rows, rowChanged), [2, 9])
  assert.deepEqual(changeStarts(splitRows(rows), splitChanged), [2, 7])
  assert.deepEqual(changeStarts([], rowChanged), [])
})

test('stepChange moves one block and stops at the ends', () => {
  assert.equal(stepChange(-1, 1, 3), 0)
  assert.equal(stepChange(-1, -1, 3), 2)
  assert.equal(stepChange(0, -1, 3), 0)
  assert.equal(stepChange(2, 1, 3), 2)
  assert.equal(stepChange(1, 1, 3), 2)
  assert.equal(stepChange(0, 1, 0), -1)
})

test('parseMode defaults to unified', () => {
  assert.equal(parseMode('split'), 'split')
  assert.equal(parseMode('x'), 'unified')
  assert.equal(parseMode(null), 'unified')
})

test('rows know their hunk and their place in it', () => {
  const rows = parseDiff(SAMPLE).rows
  assert.deepEqual(rows.map((r) => `${r.hunk}.${r.body}`), ['0.-1', '0.0', '0.1', '0.2', '0.3', '0.4', '0.5', '0.6', '1.-1', '1.0', '1.1', '1.2'])
})

test('hunkText gives the hunk as Git printed it', () => {
  const rows = parseDiff(SAMPLE).rows
  assert.equal(hunkText(rows, 0), '@@ -1,4 +1,5 @@\n one\n-two\n-three\n+TWO\n+THREE\n+THREE B\n four')
  assert.equal(hunkText(rows, 1), '@@ -20 +21 @@\n-old\n+new\n\\ No newline at end of file')
  assert.equal(hunkText(rows, 7), '')
})

test('chosenIn lists the chosen change lines of one hunk, and ignores other hunks and context', () => {
  const rows = parseDiff(SAMPLE).rows
  const picked = new Set([pickKey(rows[2]!), pickKey(rows[4]!), pickKey(rows[9]!), pickKey(rows[1]!)])
  assert.deepEqual(chosenIn(rows, 0, picked), [1, 3]) // the context line (rows[1]) is not a change
  assert.deepEqual(chosenIn(rows, 1, picked), [0])
  assert.deepEqual(chosenIn(rows, 0, new Set()), [])
})
