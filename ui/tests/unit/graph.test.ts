import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LANE_COLORS, ROW, classifyDiff, colorOf, graphWidth, laneGap, laneX, rowSegments, scrollToRow, visibleRange } from '../../src/graph'
import { parseCommitInfo, parseDiffText } from '../../src/workspace'

test('lanes keep their design spacing and squeeze when there are many', () => {
  assert.equal(laneGap(1), 0)
  assert.equal(laneGap(3), 28)
  assert.equal(laneGap(30), 28) // lanes never get closer: the dots keep their size
  assert.equal(graphWidth(80), 2 * 14 + 28 * 79)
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

import { graphLabels, initialOf, loginFromEmail, nodeRadius, personColor, wipPiece } from '../../src/graph'

test('a branch on this computer and on GitHub is ONE label with both icons', () => {
  const l = graphLabels(['HEAD -> refs/heads/staging', 'refs/remotes/origin/staging'])
  assert.deepEqual(l, [{ name: 'staging', kind: 'branch', current: true, local: true, remote: true }])
})

test('local only, GitHub only, other remotes and tags', () => {
  assert.deepEqual(graphLabels(['refs/heads/feat/x']), [{ name: 'feat/x', kind: 'branch', current: false, local: true, remote: false }])
  assert.deepEqual(graphLabels(['refs/remotes/origin/fix/y']), [{ name: 'fix/y', kind: 'branch', current: false, local: false, remote: true }])
  assert.deepEqual(graphLabels(['refs/remotes/upstream/main']), [{ name: 'upstream/main', kind: 'branch', current: false, local: false, remote: true }])
  assert.deepEqual(graphLabels(['tag: v1.0']), [{ name: 'v1.0', kind: 'tag', current: false, local: false, remote: false }])
  assert.deepEqual(graphLabels(['refs/remotes/origin/HEAD']), [])
  assert.deepEqual(graphLabels([]), [])
})

test('a remote branch with another name stays its own label', () => {
  const l = graphLabels(['refs/heads/a', 'refs/remotes/origin/b'])
  assert.deepEqual(l.map((x) => [x.name, x.local, x.remote]), [['a', true, false], ['b', false, true]])
})

test('the GitHub login is read from a noreply address, and only from there', () => {
  assert.equal(loginFromEmail('223556219+Copilot@users.noreply.github.com'), 'Copilot')
  assert.equal(loginFromEmail('hamdiRH@users.noreply.github.com'), 'hamdiRH')
  assert.equal(loginFromEmail('b@x.dev'), '')
  assert.equal(loginFromEmail(''), '')
  assert.equal(loginFromEmail('a b@users.noreply.github.com'), '')
})

test('a picture fits between lanes; the colour of a person is steady', () => {
  assert.equal(nodeRadius(1), 13)
  assert.equal(nodeRadius(3), 13)
  assert.equal(nodeRadius(80), 13) // one size, however many branches
  assert.equal(personColor('Bob'), personColor('Bob'))
  assert.ok(LANE_COLORS.includes(personColor('x')))
  assert.equal(initialOf(' ann'), 'A')
  assert.equal(initialOf(''), '?')
})

test('wipPiece draws the dotted line from the WIP row down to the current commit', () => {
  assert.deepEqual(wipPiece(0, 3), { y1: ROW / 2, y2: ROW }) // the WIP row itself: from its dot down
  assert.deepEqual(wipPiece(1, 3), { y1: 0, y2: ROW }) // rows in between: the whole height
  assert.deepEqual(wipPiece(3, 3), { y1: 0, y2: ROW / 2 }) // the current commit: from the top to its dot
  assert.equal(wipPiece(4, 3), null) // below it: nothing
  assert.equal(wipPiece(2, -1), null) // current commit not loaded: only the WIP row has a piece
  assert.deepEqual(wipPiece(0, -1), { y1: ROW / 2, y2: ROW })
})
