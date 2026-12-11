import { test } from 'node:test'
import assert from 'node:assert/strict'
import { GROUP_AT, codeIn, ignoreHint, paths, rowsOf, stagedOf, unstagedOf } from '../../src/changes'
import { parseChange, type Change } from '../../src/workspace'

const c = (path: string, o: Partial<Change> = {}): Change => ({ path, orig: '', code: 'M', staged: false, unstaged: true, x: '', y: 'M', ...o })

test('a file changed in both ways is in both lists', () => {
  const list = [c('a'), c('b', { staged: true, unstaged: false, x: 'M', y: '' }), c('both', { staged: true, x: 'A', y: 'M', code: 'A' })]
  assert.deepEqual(paths(unstagedOf(list)), ['a', 'both'])
  assert.deepEqual(paths(stagedOf(list)), ['b', 'both'])
  assert.equal(codeIn(list[2]!, 'staged'), 'A')
  assert.equal(codeIn(list[2]!, 'unstaged'), 'M')
  assert.equal(codeIn(c('x', { y: '', code: 'D' }), 'unstaged'), 'D') // an older answer without letters falls back to the code
})

test('parseChange reads the flags and keeps working with an engine that does not send them', () => {
  assert.deepEqual(parseChange({ path: 'a', code: 'M' }), { path: 'a', orig: '', code: 'M', staged: false, unstaged: true, x: '', y: 'M' })
  assert.deepEqual(parseChange({ path: 'a', code: 'M', staged: false }), { path: 'a', orig: '', code: 'M', staged: false, unstaged: true, x: '', y: 'M' })
  assert.deepEqual(parseChange({ path: 'a', code: 'M', staged: true }), { path: 'a', orig: '', code: 'M', staged: true, unstaged: false, x: 'M', y: '' })
  assert.deepEqual(parseChange({ path: 'a', code: 'A', staged: true, unstaged: true, x: 'A', y: 'M' }), { path: 'a', orig: '', code: 'A', staged: true, unstaged: true, x: 'A', y: 'M' })
})

test('new files in one folder become one row once there are enough of them', () => {
  const fresh = (p: string) => c(p, { code: '?', y: '?' })
  const many = Array.from({ length: GROUP_AT }, (_, i) => fresh(`local.dev.db/f${i}`))
  const list = [c('src/a.ts'), ...many, fresh('notes.txt'), fresh('few/a'), fresh('few/b')]
  const rows = rowsOf(list)
  assert.equal(rows.length, 5)
  assert.equal(rows[0]!.kind, 'file')
  const g = rows[1]!
  assert.equal(g.kind, 'group')
  assert.equal(g.kind === 'group' && g.dir, 'local.dev.db')
  assert.equal(g.kind === 'group' && g.files.length, GROUP_AT)
  assert.deepEqual(rows.slice(2).map((r) => (r.kind === 'file' ? r.change.path : '')), ['notes.txt', 'few/a', 'few/b'])
  assert.deepEqual(ignoreHint(rows), ['local.dev.db'])
})

test('only new files are grouped, modified files in a folder stay single', () => {
  const list = Array.from({ length: 20 }, (_, i) => c(`src/f${i}.ts`))
  assert.equal(rowsOf(list).length, 20)
  assert.equal(rowsOf([c('a/1', { code: '?', y: '?' }), c('a/2', { code: '?', y: '?' })], 2).length, 1)
})
