import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ago, parseWorkspace, pathFromHash, refChips, shortHash, workspaceHash } from '../../src/workspace'
import { pageFromHash } from '../../src/nav'

test('parseWorkspace reads a view and survives junk', () => {
  const l = parseWorkspace({ view: { branch: 'main', upstream: 'origin/main', head: 'abc', ahead: 2, behind: -4, operation: '', width: 0, more: true,
    refs: [{ full: 'refs/heads/main', name: 'main', kind: 'local', current: true, track: 'ahead 2' }, { name: '' }, { full: 'x', name: 'v1', kind: 'tag' }, 7],
    stashes: [{ hash: 'h', ref: 'stash@{0}', message: 'WIP' }],
    changes: [{ path: 'a.go', code: 'M' }, { path: '' }, { path: 'b.txt', code: '?' }],
    commits: [{ hash: 'c1', parents: ['p', 5], author: 'Bob', date: '2026-12-01T10:00:00Z', refs: ['HEAD -> refs/heads/main'], subject: 'Fix', col: 1, lines: [[0, 0, 0, 0], 'x'] }, { subject: 'no hash' }] } })
  assert.equal(l.kind, 'view')
  if (l.kind !== 'view') return
  assert.equal(l.view.ahead, 2)
  assert.equal(l.view.behind, 0) // never negative
  assert.equal(l.view.width, 1)
  assert.deepEqual(l.view.refs.map((r) => [r.name, r.kind, r.current]), [['main', 'local', true], ['v1', 'tag', false]])
  assert.deepEqual(l.view.changes.map((c) => c.path), ['a.go', 'b.txt'])
  assert.equal(l.view.commits.length, 1)
  assert.deepEqual(l.view.commits[0]!.parents, ['p'])
  assert.deepEqual(l.view.commits[0]!.lines, [[0, 0, 0, 0]])
  assert.equal(l.view.more, true)
})

test('parseWorkspace passes a Git problem through, and an empty answer is an empty view', () => {
  const p = parseWorkspace({ problem: { title: 'Not a repo', help: 'h', details: 'd', fixes: [{ id: 'pull', label: 'Pull first' }, null] } })
  assert.equal(p.kind, 'problem')
  if (p.kind === 'problem') assert.deepEqual(p.problem.fixes, [{ id: 'pull', label: 'Pull first' }])
  const e = parseWorkspace(null)
  assert.equal(e.kind, 'view')
  if (e.kind === 'view') assert.deepEqual([e.view.commits.length, e.view.refs.length, e.view.branch], [0, 0, ''])
})

test('refChips turns Git decorations into short labels', () => {
  assert.deepEqual(refChips(['HEAD -> refs/heads/main', 'tag: refs/tags/v1.0', 'refs/remotes/origin/main', 'refs/remotes/origin/HEAD', 'refs/heads/docs', 'HEAD']), [
    { label: 'main', kind: 'head' }, { label: 'v1.0', kind: 'tag' }, { label: 'origin/main', kind: 'remote' }, { label: 'docs', kind: 'branch' }, { label: 'HEAD', kind: 'head' },
  ])
  assert.deepEqual(refChips([]), [])
})

test('ago picks the right unit; shortHash cuts at 7', () => {
  const now = Date.parse('2026-12-10T12:00:00Z')
  assert.deepEqual(ago('2026-12-10T11:59:30Z', now), { key: 'now', n: 0 })
  assert.deepEqual(ago('2026-12-10T11:55:00Z', now), { key: 'minutes', n: 5 })
  assert.deepEqual(ago('2026-12-10T09:00:00Z', now), { key: 'hours', n: 3 })
  assert.deepEqual(ago('2026-12-07T12:00:00Z', now), { key: 'days', n: 3 })
  assert.deepEqual(ago('2026-10-01T12:00:00Z', now).key, 'date')
  assert.deepEqual(ago('junk', now).key, 'date')
  assert.deepEqual(ago('2027-01-01T00:00:00Z', now), { key: 'now', n: 0 }) // a clock a little off never shows a negative time
  assert.equal(shortHash('0123456789abcdef'), '0123456')
})

test('the workspace address carries the project folder, and the page is still found', () => {
  const p = 'C:\\code\\my app&x'
  const h = workspaceHash(p)
  assert.equal(pathFromHash(h), p)
  assert.equal(pageFromHash(h), 'workspace')
  assert.equal(pageFromHash('#/workspace'), 'workspace')
  assert.equal(pathFromHash('#/workspace'), '')
  assert.equal(pageFromHash('#/projects?p=x'), 'projects')
  assert.equal(pageFromHash('#/nonsense'), 'dashboard')
})
