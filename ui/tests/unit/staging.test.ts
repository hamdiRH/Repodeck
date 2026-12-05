import { test } from 'node:test'
import assert from 'node:assert/strict'
import { amendBlocker, blocker, nextTicks, parseCommitAnswer, setAll, tickedPaths } from '../../src/staging'
import { parseWorkspace, type WorkView } from '../../src/workspace'

const view = (over: Record<string, unknown> = {}): WorkView => {
  const l = parseWorkspace({ view: { branch: 'main', head: 'h1', changes: [{ path: 'a.go', code: 'M' }, { path: 'new.txt', code: '?' }], commits: [{ hash: 'h1', refs: ['HEAD -> refs/heads/main'], subject: 's' }], ...over } })
  if (l.kind !== 'view') throw new Error('view expected')
  return l.view
}

test('tracked files start ticked, new files unticked, and a choice survives a refresh', () => {
  const v = view()
  const first = nextTicks(v.changes, null)
  assert.deepEqual(first, { 'a.go': true, 'new.txt': false })
  const user = { ...first, 'a.go': false, 'new.txt': true }
  const again = nextTicks([...v.changes, { path: 'b.go', orig: '', code: 'A' }], user)
  assert.deepEqual(again, { 'a.go': false, 'new.txt': true, 'b.go': true })
  assert.deepEqual(tickedPaths(v.changes, again), ['new.txt'])
  // a file that disappeared is forgotten
  assert.deepEqual(nextTicks([v.changes[0]!], user), { 'a.go': false })
  assert.deepEqual(setAll(v.changes, true), { 'a.go': true, 'new.txt': true })
})

test('blocker gives the first reason Commit cannot be pressed', () => {
  const v = view()
  assert.equal(blocker(v, ['a.go'], 'feat: x', false), '')
  assert.equal(blocker(v, ['a.go'], '   ', false), 'commit.block.title')
  assert.equal(blocker(v, ['a.go'], 'two\nlines', false), 'commit.block.titleLines')
  assert.equal(blocker(v, [], 'x', false), 'commit.block.files')
  assert.equal(blocker(v, [], 'x', true), '') // a message-only amend needs no file
  assert.equal(blocker(view({ changes: [{ path: 'a', code: 'U' }] }), ['a'], 'x', false), 'commit.block.conflicts')
  assert.equal(blocker(view({ operation: 'rebase' }), ['a.go'], 'x', false), 'commit.block.operation')
  assert.equal(blocker(view({ operation: 'merge' }), [], 'x', false), '') // a merge commit takes everything
  assert.equal(blocker(view({ operation: 'merge' }), [], '', false), 'commit.block.title')
})

test('amending is refused when there is nothing to amend, an operation runs, or the commit is on the remote', () => {
  assert.equal(amendBlocker(view()), '')
  assert.equal(amendBlocker(view({ commits: [], head: '' })), 'commit.amend.none')
  assert.equal(amendBlocker(view({ operation: 'merge' })), 'commit.amend.operation')
  assert.equal(amendBlocker(view({ commits: [{ hash: 'h1', refs: ['HEAD -> refs/heads/main', 'refs/remotes/origin/main'], subject: 's' }] })), 'commit.amend.pushed')
  // a remote branch on an older commit does not matter
  assert.equal(amendBlocker(view({ commits: [{ hash: 'h1', refs: ['HEAD -> refs/heads/main'], subject: 's' }, { hash: 'h0', refs: ['refs/remotes/origin/main'], subject: 'old' }] })), '')
})

test('commit answers: risks, done, committed but not pushed, problem', () => {
  assert.deepEqual(parseCommitAnswer({ risks: [{ path: '.env', why: 'usually holds passwords or keys' }, { why: 'x' }] }), { kind: 'risks', risks: [{ path: '.env', why: 'usually holds passwords or keys' }] })
  assert.deepEqual(parseCommitAnswer({ message: 'Committed', committed: true }), { kind: 'done', message: 'Committed' })
  const partial = parseCommitAnswer({ message: 'Committed, but not pushed', committed: true, problem: { title: 'Rejected', help: 'Pull first', details: 'd', fixes: [{ id: 'pull', label: 'Pull first' }] } })
  assert.equal(partial.kind, 'partial')
  assert.equal(parseCommitAnswer({ problem: { title: 'No title' } }).kind, 'problem')
  assert.equal(parseCommitAnswer(null).kind, 'problem')
  assert.equal(parseCommitAnswer({ risks: [] }).kind, 'problem') // an empty list of risks is not a warning
})
