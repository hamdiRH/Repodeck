import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileTree, parseFilesMode, parsePerson, prNumber, prUrl, samePerson, splitMessage } from '../../src/detail'

test('parsePerson reads "Name <email>" and a bare name', () => {
  assert.deepEqual(parsePerson('Ann Author <ann@x.dev>'), { name: 'Ann Author', email: 'ann@x.dev' })
  assert.deepEqual(parsePerson('Ann'), { name: 'Ann', email: '' })
  assert.deepEqual(parsePerson(''), { name: '', email: '' })
})

test('samePerson ignores the case of the address only', () => {
  assert.equal(samePerson({ name: 'A', email: 'A@X.dev' }, { name: 'A', email: 'a@x.dev' }), true)
  assert.equal(samePerson({ name: 'A', email: 'a@x.dev' }, { name: 'B', email: 'a@x.dev' }), false)
})

test('splitMessage gives the title and the body without co-author lines', () => {
  assert.deepEqual(splitMessage('Add login\n\nBody one\n\n\n\nBody two\n\nCo-authored-by: Amy <a@x.dev>\n'), { title: 'Add login', body: 'Body one\n\nBody two' })
  assert.deepEqual(splitMessage('Only a title'), { title: 'Only a title', body: '' })
  assert.deepEqual(splitMessage('T\r\n\r\nB\r\n'), { title: 'T', body: 'B' })
  assert.deepEqual(splitMessage(''), { title: '', body: '' })
})

test('prNumber finds merge commits and squash titles, and nothing else', () => {
  assert.equal(prNumber('Merge pull request #42 from bob/feature'), 42)
  assert.equal(prNumber('Fix the login (#7)'), 7)
  assert.equal(prNumber('Fix #7 in the login'), 0)
  assert.equal(prNumber('Version 1.0 (#)'), 0)
  assert.equal(prNumber('Merge branch main'), 0)
})

test('prUrl needs a real owner/repo and a number', () => {
  assert.equal(prUrl('bob/api', 7), 'https://github.com/bob/api/pull/7')
  assert.equal(prUrl('', 7), '')
  assert.equal(prUrl('bob/api', 0), '')
  assert.equal(prUrl('bob/api/../x', 7), '')
})

test('fileTree groups by folder, folders first, and folded folders hide their content', () => {
  const f = (path: string) => ({ path, orig: '', code: 'M' })
  const files = [f('README.md'), f('src/b.go'), f('src/a.go'), f('src/util/x.go'), f('docs/guide.md')]
  const rows = fileTree(files)
  assert.deepEqual(rows.map((r) => `${' '.repeat(r.depth)}${r.kind === 'dir' ? r.name + '/' : r.name}`), ['docs/', ' guide.md', 'src/', ' util/', '  x.go', ' a.go', ' b.go', 'README.md'])
  assert.equal(rows.find((r) => r.kind === 'dir' && r.path === 'src')?.kind === 'dir' && (rows.find((r) => r.kind === 'dir' && r.path === 'src') as { count: number }).count, 3)
  const folded = fileTree(files, new Set(['src']))
  assert.deepEqual(folded.map((r) => r.kind === 'dir' ? r.name + '/' : r.name), ['docs/', 'guide.md', 'src/', 'README.md'])
  assert.deepEqual(fileTree([]), [])
})

test('parseFilesMode defaults to path', () => {
  assert.equal(parseFilesMode('tree'), 'tree')
  assert.equal(parseFilesMode('x'), 'path')
})
