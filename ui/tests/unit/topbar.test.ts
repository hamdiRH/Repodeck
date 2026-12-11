import { test } from 'node:test'
import assert from 'node:assert/strict'
import { branchesFor, popTarget, projectsFor } from '../../src/topbar'
import type { Project } from '../../src/api/state'
import type { Ref, WorkView } from '../../src/workspace'

const p = (name: string, o: Partial<Project> = {}): Project => ({ path: `C:\\code\\${name}`, name, github: `bob/${name}`, ssh: false, account: '', warnings: [], missing: false, ...o } as Project)
const r = (name: string, o: Partial<Ref> = {}): Ref => ({ full: `refs/heads/${name}`, name, kind: 'local', current: false, track: '', hash: 'a', ...o })

test('the project list hides missing folders, sorts by name and narrows by name, GitHub name or folder', () => {
  const list = [p('zeta'), p('Alpha'), p('gone', { missing: true }), p('beta', { github: 'org/special' })]
  assert.deepEqual(projectsFor(list, '').map((x) => x.name), ['Alpha', 'beta', 'zeta'])
  assert.deepEqual(projectsFor(list, 'SPECIAL').map((x) => x.name), ['beta'])
  assert.deepEqual(projectsFor(list, 'code\\ze').map((x) => x.name), ['zeta'])
  assert.deepEqual(projectsFor(list, 'nothing'), [])
})

test('the branch list is local branches only, the current one first, narrowed by what was typed', () => {
  const refs = [r('feat/a'), r('main', { current: true }), r('origin/main', { kind: 'remote' }), r('v1', { kind: 'tag' }), r('feat/b')]
  assert.deepEqual(branchesFor(refs, '').map((x) => x.name), ['main', 'feat/a', 'feat/b'])
  assert.deepEqual(branchesFor(refs, ' FEAT/B ').map((x) => x.name), ['feat/b'])
  assert.deepEqual(branchesFor(refs, 'origin'), [])
})

test('Pop restores the newest stash, and there is none to restore when the list is empty', () => {
  const view = { stashes: [{ hash: 'h1', ref: 'stash@{0}', message: 'new' }, { hash: 'h2', ref: 'stash@{1}', message: 'old' }] } as WorkView
  assert.equal(popTarget(view)?.hash, 'h1')
  assert.equal(popTarget({ stashes: [] } as unknown as WorkView), null)
})
