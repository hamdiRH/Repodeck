import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LANE_COLORS, ROW, classifyDiff, colorOf, graphWidth, laneGap, laneX, rowSegments, scrollToRow, visibleRange } from '../../src/graph'
import { parseCommitInfo, parseDiffText } from '../../src/workspace'

test('lanes keep their design spacing and squeeze when there are many', () => {
  assert.equal(laneGap(1), 0)
  assert.equal(laneGap(3), 28)
  assert.ok(laneGap(30) < 28)
  for (const n of [1, 2, 3, 6, 20, 80]) assert.ok(graphWidth(n) <= 168, `${n} lanes fit`)
  assert.ok(laneX(79, 80) <= graphWidth(80))
  assert.equal(laneX(0, 3), 14)
  assert.equal(laneX(2, 3), 14 + 56)
})

test('colours cycle and never fail on a negative number', () => {
  assert.equal(colorOf(0), LANE_COLORS[0])
  assert.equal(colorOf(LANE_COLORS.length), LANE_COLORS[0])
  assert.equal(colorOf(-1), LANE_COLORS[LANE_COLORS.length - 1])
})

test('rowSegments draws straight and bending lines for the right half of the row', () => {
  const seg = rowSegments([[0, 0, 0, 0], [0, 1, 1, 1], [1, 0, 0, 2], [0, 0]], 2)
  assert.equal(seg.length, 3) // the broken line is skipped
  assert.equal(seg[0]!.d, `M14 0V${ROW / 2}`)
  assert.ok(seg[1]!.d.startsWith(`M14 ${ROW / 2}C`) && seg[1]!.d.endsWith(`42 ${ROW}`))
  assert.ok(seg[2]!.d.startsWith('M42 0C') && seg[2]!.d.endsWith(`14 ${ROW / 2}`))
  assert.equal(seg[1]!.color, colorOf(1))
})

test('visibleRange builds only what is on screen, also for huge lists', () => {
  const r = visibleRange(0, 600, 10000)
  assert.equal(r.start, 0)
  assert.ok(r.end - r.start <= 14 + 8 + 2)
  const mid = visibleRange(44 * 5000, 600, 10000)
  assert.ok(mid.start >= 4990 && mid.end <= 5030 && mid.end > mid.start)
  const end = visibleRange(44 * 9990, 600, 10000)
  assert.equal(end.end, 10000)
  assert.deepEqual(visibleRange(0, 600, 0), { start: 0, end: 0 })
  assert.deepEqual(visibleRange(-50, 0, 3), { start: 0, end: 3 })
  const past = visibleRange(1e9, 600, 10)
  assert.ok(past.start <= past.end && past.end <= 10)
})

test('scrollToRow moves the least that shows the row', () => {
  assert.equal(scrollToRow(2, 0, 440), 0)
  assert.equal(scrollToRow(20, 0, 440), 20 * 44 + 44 - 440)
  assert.equal(scrollToRow(1, 440, 440), 44)
})

test('classifyDiff colours lines and cuts long output', () => {
  const d = classifyDiff('diff --git a/x b/x\nindex 1..2 100644\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new\n same\n')
  assert.deepEqual(d.lines.map((l) => l.kind), ['meta', 'meta', 'meta', 'meta', 'hunk', 'del', 'add', 'ctx'])
  assert.equal(d.cut, false)
  const big = classifyDiff('+x\n'.repeat(5000), 100)
  assert.equal(big.lines.length, 100)
  assert.equal(big.cut, true)
  assert.deepEqual(classifyDiff('').lines, [])
})

test('commit info and diff answers are read safely', () => {
  const i = parseCommitInfo({ info: { hash: 'h', author: 'B <b@x>', date: 'd', message: 'm', files: [{ path: 'a', code: 'M' }, { path: '' }, 3] } })
  assert.equal(i?.files.length, 1)
  assert.equal(parseCommitInfo({}), null)
  assert.equal(parseCommitInfo({ info: { author: 'x' } }), null)
  assert.equal(parseDiffText({ diff: 'abc' }), 'abc')
  assert.equal(parseDiffText({ diff: 3 }), '')
  assert.equal(parseDiffText(null), '')
})
