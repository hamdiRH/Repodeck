import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseState } from '../../src/api/state'
import { NO_FILTERS, accountLabelOf, parseGitStatuses, parseTagInput, statusOf, tagCounts, visibleProjects, type GitInfo } from '../../src/projects'

const g = (o: Partial<GitInfo> = {}): GitInfo => ({ branch: 'main', changed: 0, ahead: 0, behind: 0, upstream: true, error: false, ...o })
const state = parseState({
  profiles: [{ id: 'a1', label: 'Personal', username: 'bob' }, { id: 'a2', label: 'Work', username: 'bob-w' }],
  default: 'a1',
  repos: [
    { path: 'C:\\code\\zeta', name: 'zeta', github: 'bob/zeta', account: '' },
    { path: 'C:\\code\\Alpha', name: 'Alpha', github: 'acme/alpha', account: 'a2', warnings: ['w1', 'w2'] },
    { path: 'D:\\old\\gone', name: 'gone', github: 'bob/gone', missing: true },
    { path: 'C:\\code\\beta', name: 'beta', github: 'bob/beta' },
  ],
  favorites: ['C:\\code\\zeta'],
  tags: { 'C:\\code\\Alpha': ['Work', 'client a'], 'C:\\code\\beta': ['work'] },
  collections: [{ id: 'c1', name: 'Client A', paths: ['C:\\code\\Alpha', 'C:\\code\\beta'] }],
})
const gits: Record<string, GitInfo> = {
  'C:\\code\\zeta': g(),
  'C:\\code\\Alpha': g({ changed: 3, ahead: 1 }),
  'C:\\code\\beta': g({ behind: 2 }),
}
const names = (f: Partial<typeof NO_FILTERS>) => visibleProjects(state, gits, { ...NO_FILTERS, ...f }).map((p) => p.name)

test('state carries tags and collections safely', () => {
  assert.deepEqual(state.tags['C:\\code\\beta'], ['work'])
  assert.equal(state.collections[0]!.name, 'Client A')
  const junk = parseState({ tags: [1], collections: 'x' })
  assert.deepEqual([junk.tags, junk.collections], [{}, []])
  assert.deepEqual(parseState({ tags: { a: 'x', b: ['t', 3] } }).tags, { a: [], b: ['t'] })
})

test('git status answer is read safely', () => {
  assert.deepEqual(parseGitStatuses({ git: { p: { branch: 'dev', changed: 2, ahead: 1, behind: 0, upstream: true, error: false } } }).p, { branch: 'dev', changed: 2, ahead: 1, behind: 0, upstream: true, error: false })
  assert.deepEqual(parseGitStatuses(null), {})
  assert.deepEqual(parseGitStatuses({ git: { p: { changed: -3, behind: 'x' } } }).p, { branch: '', changed: 0, ahead: 0, behind: 0, upstream: false, error: false })
})

test('the status of a project: the most important thing wins', () => {
  const p = state.projects
  assert.equal(statusOf(p[2]!, undefined), 'missing')
  assert.equal(statusOf(p[0]!, undefined), 'unknown')
  assert.equal(statusOf(p[0]!, g({ error: true })), 'error')
  assert.equal(statusOf(p[0]!, g({ changed: 1, behind: 5 })), 'changed')
  assert.equal(statusOf(p[0]!, g({ behind: 5, ahead: 1 })), 'behind')
  assert.equal(statusOf(p[0]!, g({ ahead: 1 })), 'ahead')
  assert.equal(statusOf(p[0]!, g()), 'clean')
})

test('favourites come first, the rest by name without regard to case', () => {
  assert.deepEqual(names({}), ['zeta', 'Alpha', 'beta', 'gone'])
})

test('search looks at name, owner, folder and tags, ignoring case', () => {
  assert.deepEqual(names({ query: 'ALPHA' }), ['Alpha'])
  assert.deepEqual(names({ query: 'acme' }), ['Alpha'])
  assert.deepEqual(names({ query: 'old\\' }), ['gone'])
  assert.deepEqual(names({ query: 'client a' }), ['Alpha'])
  assert.deepEqual(names({ query: '  bob/ ' }), ['zeta', 'beta', 'gone'])
  assert.deepEqual(names({ query: 'nothing' }), [])
})

test('filters: status, favourites, tag (any case), collection, and together', () => {
  assert.deepEqual(names({ status: 'changed' }), ['Alpha'])
  assert.deepEqual(names({ status: 'pull' }), ['beta'])
  assert.deepEqual(names({ status: 'push' }), ['Alpha'])
  assert.deepEqual(names({ status: 'problem' }), ['gone'])
  assert.deepEqual(names({ favorites: true }), ['zeta'])
  assert.deepEqual(names({ tag: 'WORK' }), ['Alpha', 'beta'])
  assert.deepEqual(names({ collection: 'c1' }), ['Alpha', 'beta'])
  assert.deepEqual(names({ collection: 'c1', status: 'pull' }), ['beta'])
  assert.deepEqual(names({ collection: 'missing-id' }), [])
  assert.deepEqual(names({ tag: 'work', query: 'beta', favorites: false }), ['beta'])
})

test('before the status arrives nothing is called changed or behind', () => {
  const none = visibleProjects(state, {}, { ...NO_FILTERS, status: 'changed' })
  assert.deepEqual(none, [])
})

test('tag counts merge tags that differ only by case, most used first', () => {
  assert.deepEqual(tagCounts(state), [{ tag: 'Work', count: 2 }, { tag: 'client a', count: 1 }])
})

test('tag input: commas, spaces, repeats, and the limits', () => {
  assert.deepEqual(parseTagInput(' work , Work,client   a,, '), { tags: ['work', 'client a'], error: '' })
  assert.deepEqual(parseTagInput(''), { tags: [], error: '' })
  assert.equal(parseTagInput('x'.repeat(25)).error, 'tooLong')
  assert.equal(parseTagInput('é'.repeat(24)).error, '')
  assert.equal(parseTagInput('1,2,3,4,5,6,7,8,9').error, 'tooMany')
  assert.equal(parseTagInput('1,2,3,4,5,6,7,8').error, '')
})

test('the account shown is the project\'s own, or the default marked as such', () => {
  assert.deepEqual(accountLabelOf(state.projects[1]!, state), { label: 'Work', isDefault: false })
  assert.deepEqual(accountLabelOf(state.projects[0]!, state), { label: 'Personal', isDefault: true })
  assert.deepEqual(accountLabelOf(state.projects[0]!, parseState({})), { label: '', isDefault: true })
})
