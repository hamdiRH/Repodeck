import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addFolder, clampDepth, cleanPath, isAbsolutePath, leaf, parseProgress, parseResult, MAX_DEPTH, MIN_DEPTH } from '../../src/scan'
import { parseState } from '../../src/api/state'

test('absolute paths: drive, network and Unix; relative ones are refused', () => {
  for (const ok of ['C:\\code', 'c:/code', 'D:\\', '\\\\server\\share\\code', '/home/me/code']) assert.equal(isAbsolutePath(ok), true, ok)
  for (const bad of ['code', '.\\code', '..\\code', 'C:code', '~/code', '']) assert.equal(isAbsolutePath(bad), false, bad)
})

test('"Copy as path" quotes and spaces are removed', () => {
  assert.equal(cleanPath('  "C:\\My Code"  '), 'C:\\My Code')
  assert.equal(cleanPath('""C:\\x""'), 'C:\\x')
  assert.equal(cleanPath('C:\\a b'), 'C:\\a b')
})

test('addFolder refuses empty, relative and repeated folders (case and trailing slash do not matter)', () => {
  assert.deepEqual(addFolder([], '   '), { ok: false, reason: 'empty' })
  assert.deepEqual(addFolder([], 'code'), { ok: false, reason: 'relative' })
  assert.deepEqual(addFolder(['C:\\Code'], 'c:\\code\\'), { ok: false, reason: 'duplicate' })
  assert.deepEqual(addFolder(['C:\\Code'], '"D:\\work"'), { ok: true, folders: ['C:\\Code', 'D:\\work'] })
})

test('depth is kept between the engine limits', () => {
  assert.equal(clampDepth(0), MIN_DEPTH)
  assert.equal(clampDepth(99), MAX_DEPTH)
  assert.equal(clampDepth(3.9), 3)
  assert.equal(clampDepth(NaN), 5)
  assert.equal(MAX_DEPTH, 12) // engine: maxScanDepth
})

test('progress and result are read safely', () => {
  assert.deepEqual(parseProgress({ running: true, visited: 12, found: 2, folder: 'C:\\x' }), { running: true, visited: 12, found: 2, folder: 'C:\\x' })
  assert.deepEqual(parseProgress(null), { running: false, visited: 0, found: 0, folder: '' })
  assert.equal(parseProgress({ visited: -4 }).visited, 0)
  assert.deepEqual(parseResult({ added: 2, addedPaths: ['a', 7, 'b'], repos: [{}, {}, {}] }), { added: 2, addedPaths: ['a', 'b'], total: 3 })
  assert.deepEqual(parseResult({}), { added: 0, addedPaths: [], total: 0 })
})

test('leaf gives the last folder name', () => {
  assert.equal(leaf('C:\\code\\my-app'), 'my-app')
  assert.equal(leaf('/home/me/app/'), 'app')
})

test('the state carries the scan depth, with the default when missing or wrong', () => {
  assert.equal(parseState({ scanDepth: 3 }).scanDepth, 3)
  assert.equal(parseState({}).scanDepth, 5)
  assert.equal(parseState({ scanDepth: 0 }).scanDepth, 5)
  assert.equal(parseState({ scanDepth: '4' }).scanDepth, 5)
})
