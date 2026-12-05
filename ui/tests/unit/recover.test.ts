import { test } from 'node:test'
import assert from 'node:assert/strict'
import { discardBlocker, parseSaved, savedSummary, undoBlocker, undoKey, undoKinds, writeGit } from '../../src/recover'
import { parseWorkspace, type WorkView } from '../../src/workspace'
import { en } from '../../src/i18n/en'

const view = (over: Record<string, unknown> = {}): WorkView => {
  const l = parseWorkspace({ view: { branch: 'main', head: 'h1', ...over } })
  if (l.kind !== 'view') throw new Error('view expected')
  return l.view
}

test('the view carries what Undo would take back, or nothing', () => {
  assert.equal(view().undo, null)
  assert.deepEqual(view({ undo: { id: 'u1', kind: 'merge', detail: 'dev' } }).undo, { id: 'u1', kind: 'merge', detail: 'dev' })
  assert.equal(view({ undo: { id: '', kind: 'merge' } }).undo, null)
  assert.equal(view({ undo: 'x' }).undo, null)
})

test('every kind of action the engine can remember has words, and an unknown one a safe sentence', () => {
  for (const k of undoKinds) assert.ok((en as Record<string, string>)[undoKey(k)], k)
  assert.equal(undoKey('something-new'), 'undo.kind.other')
  assert.ok((en as Record<string, string>)['undo.kind.other'])
})

test('Undo needs something to undo and no operation in progress', () => {
  assert.equal(undoBlocker(view()), 'undo.none')
  assert.equal(undoBlocker(view({ undo: { id: 'u', kind: 'commit', detail: '' } })), '')
  assert.equal(undoBlocker(view({ operation: 'merge', undo: { id: 'u', kind: 'commit', detail: '' } })), 'undo.operation')
})

test('Discard all needs changes, no operation and no conflicts', () => {
  assert.equal(discardBlocker(view()), 'discard.none')
  const one = [{ path: 'a', code: 'M' }]
  assert.equal(discardBlocker(view({ changes: one })), '')
  assert.equal(discardBlocker(view({ changes: one, operation: 'rebase' })), 'discard.operation')
  assert.equal(discardBlocker(view({ changes: [...one, { path: 'b', code: 'U' }] })), 'discard.conflicts')
})

test('parseSaved reads saved copies and ignores nonsense', () => {
  const list = parseSaved({ saved: [
    { ref: 'refs/ghm-backup/1', when: '2026-12-01T10:00:00Z', kind: 'files', title: '', files: ['a.txt', 'b.txt', 7], usable: true },
    { ref: 'refs/ghm-backup/2', when: '', kind: 'commit', title: 'Add x', usable: false },
    { ref: '' }, null, 5,
  ] })
  assert.equal(list.length, 2)
  assert.deepEqual(list[0]!.files, ['a.txt', 'b.txt'])
  assert.equal(list[1]!.usable, false)
  assert.deepEqual(parseSaved(undefined), [])
  assert.deepEqual(parseSaved({ saved: 'x' }), [])
})

test('savedSummary shows the title of a commit, or the first files and how many more', () => {
  const [files, commit] = parseSaved({ saved: [{ ref: 'r1', kind: 'files', files: ['a', 'b', 'c', 'd', 'e'] }, { ref: 'r2', kind: 'commit', title: 'Add x' }] })
  assert.deepEqual(savedSummary(files!), { title: 'a, b, c', more: 2 })
  assert.deepEqual(savedSummary(commit!), { title: 'Add x', more: 0 })
})

test('writeGit always says which branch and operation the user was looking at, and turns every failure into an answer', async () => {
  const seen: Record<string, unknown>[] = []
  const ok = await writeGit(async (_a, b) => { seen.push(b ?? {}); return { message: 'Done' } }, 'git-undo', 'C:\\p', view({ operation: 'merge' }), { ref: 'u1' })
  assert.deepEqual(ok, { ok: true, message: 'Done' })
  assert.deepEqual(seen[0], { path: 'C:\\p', git: { ref: 'u1', branch: 'main', operation: 'merge' } })
  const bad = await writeGit(async () => ({ problem: { title: 'No', help: '', details: '', fixes: [] } }), 'git-undo', 'p', view(), {})
  assert.equal(bad.ok, false)
  const thrown = await writeGit(async () => { throw new Error('boom') }, 'git-undo', 'p', view(), {})
  assert.deepEqual(thrown, { ok: false, problem: null, reason: 'boom' })
})
