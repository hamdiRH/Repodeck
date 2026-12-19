import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseState } from '../../src/api/state'
import { RECENT_DAYS, recentCount, tagColor, NO_FILTERS, PAGE_SIZE, accountLabelOf, pageButtons, pageOf, tileColor, tileLetter, parseGitStatuses, parseTagInput, statusOf, tagCounts, visibleProjects, type GitInfo } from '../../src/projects'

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

test('pageOf cuts the list into pages of 12 and keeps a wrong page number inside the list', () => {
  const list = Array.from({ length: 30 }, (_, i) => i)
  assert.equal(PAGE_SIZE, 12)
  assert.deepEqual(pageOf(list, 1), { items: list.slice(0, 12), page: 1, pages: 3, from: 1, to: 12 })
  assert.deepEqual(pageOf(list, 3), { items: list.slice(24), page: 3, pages: 3, from: 25, to: 30 })
  assert.equal(pageOf(list, 9).page, 3)
  assert.equal(pageOf(list, 0).page, 1)
  assert.equal(pageOf(list, Number.NaN).page, 1)
  assert.deepEqual(pageOf([], 1), { items: [], page: 1, pages: 1, from: 0, to: 0 })
})

test('pageButtons keeps the first, the last and two either side of the current page, with a gap mark between', () => {
  assert.deepEqual(pageButtons(1, 3), [1, 2, 3])
  assert.deepEqual(pageButtons(1, 10), [1, 2, 3, 0, 10])
  assert.deepEqual(pageButtons(5, 10), [1, 0, 3, 4, 5, 6, 7, 0, 10])
  assert.deepEqual(pageButtons(10, 10), [1, 0, 8, 9, 10])
})

test('a project square takes its account colour, else a steady colour from its name, and the first letter', () => {
  const s = parseState({ profiles: [{ id: 'a1', label: 'P', username: 'bob', color: '#8B6CFF' }, { id: 'a2', label: 'W', username: 'w', color: 'nope' }], default: 'a1', repos: [] })
  const mine = { path: 'C:\\x\\api', name: 'api', github: '', ssh: false, account: '', warnings: [], missing: false }
  assert.equal(tileColor(mine, s), '#8B6CFF')
  const odd = { ...mine, account: 'a2' }
  assert.match(tileColor(odd, s), /^#[0-9A-F]{6}$/)
  assert.equal(tileColor(odd, s), tileColor(odd, s))
  assert.equal(tileLetter('api'), 'A')
  assert.equal(tileLetter('_3d-viewer'), '3')
  assert.equal(tileLetter('émile'), 'É')
  assert.equal(tileLetter('---'), '?')
})

test('Recent keeps projects opened in the last 30 days, last opened first', () => {
  const now = 10_000_000
  const s = parseState({
    repos: [{ path: 'a', name: 'a' }, { path: 'b', name: 'b' }, { path: 'c', name: 'c' }, { path: 'd', name: 'd' }],
    opened: { a: now - 100, b: now - 5000, c: now - (RECENT_DAYS + 1) * 86400, gone: now, d: 'x' },
  })
  assert.equal(recentCount(s, now), 2)
  const list = visibleProjects(s, {}, { ...NO_FILTERS, recent: true }, now)
  assert.deepEqual(list.map((p) => p.name), ['a', 'b'])
  assert.deepEqual(visibleProjects(s, {}, NO_FILTERS, now).map((p) => p.name), ['a', 'b', 'c', 'd'])
})

test('opened times that are not numbers are dropped, and a tag always gets the same colour', () => {
  assert.deepEqual(parseState({ opened: { a: 5, b: 'x', c: -1 } }).opened, { a: 5 })
  assert.deepEqual(parseState({ opened: [1] }).opened, {})
  assert.equal(tagColor('Work'), tagColor('work'))
  assert.match(tagColor('x'), /^#[0-9A-F]{6}$/)
})
