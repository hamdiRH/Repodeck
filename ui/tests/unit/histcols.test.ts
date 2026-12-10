import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AUTO_GRAPH, COL_LIMITS, DEFAULT_COLS, MIN_MESSAGE, fitCols, graphColumn, setWidth, template, type Cols } from '../../src/histcols'

test('the graph column follows the lanes until the user chooses a width', () => {
  assert.equal(graphColumn(DEFAULT_COLS, 100), 100)
  assert.equal(graphColumn(DEFAULT_COLS, 10), AUTO_GRAPH.min)
  assert.equal(graphColumn(DEFAULT_COLS, 900), AUTO_GRAPH.max)
  assert.equal(graphColumn({ ...DEFAULT_COLS, graph: 70 }, 900), 70)
})
test('setWidth keeps every column inside its own limits', () => {
  assert.equal(setWidth(DEFAULT_COLS, 'labels', 5).labels, COL_LIMITS.labels.min)
  assert.equal(setWidth(DEFAULT_COLS, 'labels', 5000).labels, COL_LIMITS.labels.max)
  assert.equal(setWidth(DEFAULT_COLS, 'graph', 200).graph, 200)
  assert.equal(setWidth(DEFAULT_COLS, 'date', 120.4).date, 120)
})
test('template gives the same text for header and rows, message in the middle', () => {
  assert.equal(template({ labels: 200, graph: 120, date: 100 }, 50), '200px 120px minmax(0, 1fr) 100px')
  assert.equal(template(DEFAULT_COLS, 90), '190px 90px minmax(0, 1fr) 104px')
})
test('fitCols leaves the message room by shrinking the other columns, never below their minimum', () => {
  const wide: Cols = { labels: 400, graph: 600, date: 200 }
  const f = fitCols(wide, 100, 900)
  assert.ok(f.labels + graphColumn(f, 100) + f.date + 46 + MIN_MESSAGE <= 900)
  assert.ok(f.labels >= COL_LIMITS.labels.min && (f.graph ?? 0) >= COL_LIMITS.graph.min && f.date >= COL_LIMITS.date.min)
  assert.deepEqual(fitCols(DEFAULT_COLS, 100, 2000), DEFAULT_COLS)
  const tiny = fitCols(wide, 100, 100) // a window too small for everything: the minimums
  assert.equal(tiny.labels, COL_LIMITS.labels.min)
  assert.equal(tiny.date, COL_LIMITS.date.min)
})
