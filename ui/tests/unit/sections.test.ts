import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ALL_OPEN, canSwitch, filterPulls, isShown, jumpTarget, parseOpen, parsePulls, pullChip, pullTarget, toggleOpen } from '../../src/sections'
import type { Commit, Ref } from '../../src/workspace'

const commit = (hash: string, refs: string[] = []): Commit => ({ hash, parents: [], author: '', date: '', email: '', refs, subject: '', col: 0, lines: [] })
const ref = (name: string, kind: Ref['kind'], hash: string, current = false): Ref => ({ full: `refs/x/${name}`, name, kind, current, track: '', hash })

test('parseOpen opens everything unless a section was folded', () => {
  assert.deepEqual(parseOpen(null), ALL_OPEN)
  assert.deepEqual(parseOpen('not json'), ALL_OPEN)
  assert.deepEqual(parseOpen('[1,2]'), ALL_OPEN)
  assert.deepEqual(parseOpen('{"tags":false,"local":"no","pulls":false}'), { ...ALL_OPEN, tags: false, pulls: false })
})

test('toggleOpen flips one section and keeps the others', () => {
  const next = toggleOpen(ALL_OPEN, 'stashes')
  assert.equal(next.stashes, false)
  assert.equal(next.local, true)
  assert.equal(ALL_OPEN.stashes, true)
  assert.equal(toggleOpen(next, 'stashes').stashes, true)
})

test('a filter shows the matches of a folded section', () => {
  const folded = toggleOpen(ALL_OPEN, 'tags')
  assert.equal(isShown(folded, 'tags', ''), false)
  assert.equal(isShown(folded, 'tags', '  '), false)
  assert.equal(isShown(folded, 'tags', 'v1'), true)
  assert.equal(isShown(folded, 'local', ''), true)
})

test('jumpTarget finds the commit by hash, then by label, and says nothing when it is further back', () => {
  const commits = [commit('a1', ['HEAD -> refs/heads/main', 'refs/remotes/origin/main']), commit('b2', ['tag: refs/tags/v1.0']), commit('c3')]
  assert.equal(jumpTarget(ref('dev', 'local', 'c3'), commits), 'c3')
  assert.equal(jumpTarget(ref('main', 'local', ''), commits), 'a1')
  assert.equal(jumpTarget(ref('origin/main', 'remote', 'zzz'), commits), 'a1')
  assert.equal(jumpTarget(ref('v1.0', 'tag', 'tagobject'), commits), 'b2')
  assert.equal(jumpTarget(ref('v1.0', 'local', 'nope'), commits), '') // a branch is not a tag with the same name
  assert.equal(jumpTarget(ref('old', 'local', 'far'), commits), '')
})

test('canSwitch is false for the current branch and during an operation', () => {
  assert.equal(canSwitch({ kind: 'local', current: false }, ''), true)
  assert.equal(canSwitch({ kind: 'local', current: true }, ''), false)
  assert.equal(canSwitch({ kind: 'remote', current: false }, ''), true)
  assert.equal(canSwitch({ kind: 'tag', current: false }, ''), true)
  assert.equal(canSwitch({ kind: 'local', current: false }, 'rebase'), false)
})

test('parsePulls keeps good rows, drops rows without a GitHub address and reads the note', () => {
  const r = parsePulls({ pulls: [{ number: 7, title: 'A', branch: 'f', author: 'bob', draft: true, url: 'https://github.com/o/r/pull/7' }, { number: 8, url: 'http://evil.test/x' }, { number: 0, url: 'https://github.com/o/r/pull/0' }, 5, null], note: 'no-gh' })
  assert.equal(r.pulls.length, 1)
  assert.equal(r.pulls[0]?.draft, true)
  assert.equal(r.note, 'no-gh')
  assert.deepEqual(parsePulls(undefined), { pulls: [], note: '' })
  assert.equal(parsePulls({ note: 'weird' }).note, '')
})

test('filterPulls looks at title, branch, author and number', () => {
  const list = parsePulls({ pulls: [{ number: 7, title: 'Add login', branch: 'feature/login', author: 'bob', url: 'https://github.com/o/r/pull/7' }, { number: 12, title: 'Fix typo', branch: 'docs', author: 'amy', url: 'https://github.com/o/r/pull/12' }] }).pulls
  assert.equal(filterPulls(list, '').length, 2)
  assert.deepEqual(filterPulls(list, 'LOGIN').map((p) => p.number), [7])
  assert.deepEqual(filterPulls(list, 'amy').map((p) => p.number), [12])
  assert.deepEqual(filterPulls(list, '#12').map((p) => p.number), [12])
  assert.equal(filterPulls(list, 'zzz').length, 0)
})

test('pullTarget prefers the branch on GitHub and falls back to the local one', () => {
  const commits = [commit('a1'), commit('b2')]
  const refs = [ref('origin/feature', 'remote', 'b2'), ref('feature', 'local', 'a1')]
  const pull = { number: 1, title: '', branch: 'feature', author: '', draft: false, url: '' }
  assert.equal(pullTarget(pull, refs, commits), 'b2')
  assert.equal(pullTarget(pull, [ref('feature', 'local', 'a1')], commits), 'a1')
  assert.equal(pullTarget(pull, [], commits), '')
  assert.equal(pullTarget({ ...pull, branch: 'v1' }, [ref('v1', 'tag', 'a1')], commits), '')
})

test('pullChip counts open pull requests and drafts, and shows nothing when unknown, failed or empty', () => {
  const one = (n: number, draft = false) => ({ number: n, title: '', branch: '', author: '', draft, url: 'https://github.com/o/r/pull/' + n })
  assert.equal(pullChip(null), null)
  assert.equal(pullChip({ pulls: [], note: '' }), null)
  assert.equal(pullChip({ pulls: [one(1)], note: 'failed' }), null)
  assert.equal(pullChip({ pulls: [], note: 'no-gh' }), null)
  assert.deepEqual(pullChip({ pulls: [one(1), one(2, true), one(3, true)], note: '' }), { n: 3, drafts: 2 })
})
