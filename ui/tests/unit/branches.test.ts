import { test } from 'node:test'
import assert from 'node:assert/strict'
import { actionsFor, filterRefs, nameProblem, parseBranchAnswer, stashBlocker, branchTree } from '../../src/branches'
import { parseWorkspace, type Ref, type WorkView } from '../../src/workspace'

const view = (over: Record<string, unknown> = {}): WorkView => {
  const l = parseWorkspace({ view: { branch: 'main', head: 'h1', ...over } })
  if (l.kind !== 'view') throw new Error('view expected')
  return l.view
}
const ref = (name: string, kind: Ref['kind'], current = false): Ref => ({ full: `refs/x/${name}`, name, kind, current, track: '', hash: '' })

test('filterRefs ignores case and keeps everything for an empty filter', () => {
  const refs = [ref('main', 'local'), ref('Feature/Login', 'local'), ref('origin/main', 'remote')]
  assert.equal(filterRefs(refs, '').length, 3)
  assert.equal(filterRefs(refs, '  ').length, 3)
  assert.deepEqual(filterRefs(refs, 'login').map((r) => r.name), ['Feature/Login'])
  assert.deepEqual(filterRefs(refs, 'MAIN').map((r) => r.name), ['main', 'origin/main'])
  assert.equal(filterRefs(refs, 'zzz').length, 0)
})

test('nameProblem explains why a branch name cannot be used', () => {
  const have = ['main', 'dev']
  assert.equal(nameProblem('feature/login-2', have), '')
  assert.equal(nameProblem('', have), 'branch.name.empty')
  assert.equal(nameProblem('   ', have), 'branch.name.empty')
  assert.equal(nameProblem('my branch', have), 'branch.name.space')
  for (const bad of ['a~b', 'a^b', 'a:b', 'a?b', 'a*b', 'a[b', 'a\\b', 'a..b', 'a@{b', '@', 'a\u0007b']) assert.equal(nameProblem(bad, have), 'branch.name.chars', bad)
  for (const bad of ['-x', '/x', 'x/', 'x.', 'x.lock', 'a//b', 'a/.b', 'a.lock/b']) assert.equal(nameProblem(bad, have), 'branch.name.shape', bad)
  assert.equal(nameProblem('main', have), 'branch.name.exists')
  // renaming to the same name is not a clash with itself
  assert.equal(nameProblem('main', have, 'main'), '')
  assert.equal(nameProblem('dev', have, 'main'), 'branch.name.exists')
})

test('actionsFor offers the right choices for a branch, a remote branch and a tag', () => {
  const v = view()
  const ids = (r: Ref, w = v) => actionsFor(r, w).map((c) => c.id)
  assert.deepEqual(ids(ref('dev', 'local')), ['switch', 'merge', 'rebase', 'branch', 'rename', 'delete'])
  assert.deepEqual(ids(ref('main', 'local', true)), ['branch', 'rename', 'delete'])
  assert.deepEqual(ids(ref('origin/dev', 'remote')), ['switch', 'merge', 'rebase', 'branch'])
  assert.deepEqual(ids(ref('v1', 'tag')), ['switch', 'branch'])
  // the branch you are on cannot be deleted
  assert.equal(actionsFor(ref('main', 'local', true), v).find((c) => c.id === 'delete')?.blocked, 'branch.block.current')
  assert.equal(actionsFor(ref('dev', 'local'), v).find((c) => c.id === 'delete')?.blocked, '')
})

test('during a merge or rebase nothing that moves branches is allowed; on a detached HEAD merge and rebase are not', () => {
  const busy = view({ operation: 'merge' })
  for (const c of actionsFor(ref('dev', 'local'), busy)) {
    if (c.id === 'rename' || c.id === 'delete') assert.equal(c.blocked, '', c.id)
    else assert.equal(c.blocked, 'branch.block.operation', c.id)
  }
  const detached = view({ branch: '' })
  const m = actionsFor(ref('dev', 'local'), detached)
  assert.equal(m.find((c) => c.id === 'merge')?.blocked, 'branch.block.detached')
  assert.equal(m.find((c) => c.id === 'rebase')?.blocked, 'branch.block.detached')
  assert.equal(m.find((c) => c.id === 'switch')?.blocked, '')
})

test('stashBlocker needs changes and no operation in progress', () => {
  assert.equal(stashBlocker(view()), 'branch.stash.none')
  assert.equal(stashBlocker(view({ changes: [{ path: 'a', code: 'M' }] })), '')
  assert.equal(stashBlocker(view({ operation: 'rebase', changes: [{ path: 'a', code: 'M' }] })), 'branch.block.operation')
})

test('parseBranchAnswer reads a message, a conflict notice and a problem', () => {
  assert.deepEqual(parseBranchAnswer({ message: 'Now on dev' }), { kind: 'ok', message: 'Now on dev', conflicts: false })
  assert.deepEqual(parseBranchAnswer({ message: 'Conflicts found. Resolve them, then Continue or Abort. Restore point: x' }), { kind: 'ok', message: 'Conflicts found. Resolve them, then Continue or Abort. Restore point: x', conflicts: true })
  const p = parseBranchAnswer({ problem: { title: 'No', help: 'h', details: 'd', fixes: [] } })
  assert.equal(p.kind, 'problem')
  assert.deepEqual(parseBranchAnswer(null), { kind: 'ok', message: '', conflicts: false })
  assert.deepEqual(parseBranchAnswer({ message: 5 }), { kind: 'ok', message: '', conflicts: false })
})

const R = (name: string): Ref => ({ full: `refs/heads/${name}`, name, kind: 'local', current: false, track: '', hash: 'a'.repeat(40) })

test('the branch tree puts names with slashes into folders, folders first', () => {
  const t = branchTree([R('main'), R('docs/b'), R('docs/a'), R('fix/ui/x'), R('dev')])
  assert.deepEqual(t.map((n) => (n.kind === 'folder' ? `${n.name}/${n.count}` : n.label)), ['docs/2', 'fix/1', 'dev', 'main'])
  const docs = t[0]!
  assert.equal(docs.kind, 'folder')
  if (docs.kind === 'folder') assert.deepEqual(docs.children.map((n) => (n.kind === 'ref' ? n.label : '?')), ['a', 'b'])
  const fix = t[1]!
  if (fix.kind === 'folder') {
    const ui = fix.children[0]!
    assert.equal(ui.kind === 'folder' ? ui.key : '', 'fix/ui')
  }
  assert.deepEqual(branchTree([]), [])
})
