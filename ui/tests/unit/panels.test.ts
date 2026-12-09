import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULTS, HANDLE, LIMITS, MIN_CENTER, columns, dragged, fit, parseSizes } from '../../src/panels'

test('each panel stays inside its own limits', () => {
  assert.deepEqual(fit({ left: 10, right: 5000 }, 2000), { left: LIMITS.left.min, right: LIMITS.right.max })
  assert.deepEqual(fit({ left: 9999, right: 10 }, 2000), { left: LIMITS.left.max, right: LIMITS.right.min })
})

test('the middle panel keeps its minimum width when the window allows it', () => {
  const total = 1000
  const f = fit({ left: 420, right: 560 }, total)
  assert.ok(total - 2 * HANDLE - f.left - f.right >= MIN_CENTER)
  assert.ok(f.left >= LIMITS.left.min && f.right >= LIMITS.right.min)
})

test('a window too small for everything shrinks the panels to their minimums, never below', () => {
  assert.deepEqual(fit({ left: 300, right: 400 }, 500), { left: LIMITS.left.min, right: LIMITS.right.min })
})

test('dragging the left handle to the right grows the left panel; the right panel does not move', () => {
  const s = dragged({ left: 236, right: 348 }, 'left', 236, 40, 1600)
  assert.deepEqual(s, { left: 276, right: 348 })
})

test('dragging the right handle to the left grows the right panel', () => {
  const s = dragged({ left: 236, right: 348 }, 'right', 348, -60, 1600)
  assert.deepEqual(s, { left: 236, right: 408 })
})

test('a drag cannot go below the minimum or above the limit', () => {
  assert.equal(dragged(DEFAULTS, 'left', 236, -500, 1600).left, LIMITS.left.min)
  assert.equal(dragged(DEFAULTS, 'right', 348, -900, 1600).right, LIMITS.right.max)
})

test('a drag cannot squeeze the middle panel below its minimum', () => {
  const s = dragged({ left: 236, right: 348 }, 'left', 236, 400, 1000)
  assert.ok(1000 - 2 * HANDLE - s.left - s.right >= MIN_CENTER)
})

test('saved sizes are read safely', () => {
  assert.deepEqual(parseSizes(null), DEFAULTS)
  assert.deepEqual(parseSizes({ left: 'x', right: NaN }), DEFAULTS)
  assert.deepEqual(parseSizes({ left: 5, right: 9999 }), { left: LIMITS.left.min, right: LIMITS.right.max })
  assert.deepEqual(parseSizes({ left: 300, right: 400 }), { left: 300, right: 400 })
})

test('the grid has five columns: panel, handle, middle, handle, panel', () => {
  assert.equal(columns({ left: 250, right: 300 }), '250px 10px minmax(0, 1fr) 10px 300px')
})
