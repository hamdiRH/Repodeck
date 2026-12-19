import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseState } from '../../src/api/state'
import { betterAccount, effectiveAccountId, filterRepos, isAbsolute, parseRepoInput, parseRepoList, suggestAccount } from '../../src/clone'

const state = parseState({
  profiles: [{ id: 'a1', label: 'Personal', username: 'bob' }, { id: 'a2', label: 'Work', username: 'bob-w' }],
  default: 'a1',
  rules: [{ id: 'r1', type: 'owner', value: 'Acme', account: 'a2' }, { id: 'r2', type: 'folder', value: 'C:\\x', account: 'a2' }, { id: 'r3', type: 'owner', value: 'ghost', account: 'zzz' }],
  repos: [
    { path: 'C:\\code\\one', name: 'one', github: 'bob-w/one', account: '' },
    { path: 'C:\\code\\two', name: 'two', github: 'bob-w/two', account: 'a2' },
    { path: 'C:\\code\\three', name: 'three', github: 'other/three', account: '' },
    { path: 'C:\\code\\four', name: 'four', github: '', account: '' },
  ],
})

test('parseRepoInput reads the usual address forms', () => {
  for (const s of ['bob/app', ' bob/app ', 'https://github.com/bob/app', 'https://github.com/bob/app.git', 'https://github.com/bob/app/', 'git@github.com:bob/app.git', 'ssh://git@github.com/bob/app.git', 'https://user@github.com/bob/app']) {
    assert.deepEqual(parseRepoInput(s), { owner: 'bob', repo: 'app', path: 'bob/app' }, s)
  }
  assert.equal(parseRepoInput('bob/my.repo-1_x')?.repo, 'my.repo-1_x')
})

test('parseRepoInput refuses anything else', () => {
  for (const s of ['', 'bob', 'bob/', '/app', 'a/b/c', 'bob/a b', '-bob/app', 'bob/..', 'https://gitlab.com/bob/app', 'bob/app;rm', 'x'.repeat(40) + '/a']) {
    assert.equal(parseRepoInput(s), null, s)
  }
})

test('suggestAccount: owner rule first, then same username, then default', () => {
  assert.deepEqual(suggestAccount(state, 'acme'), { id: 'a2', reason: 'rule' })
  assert.deepEqual(suggestAccount(state, 'BOB-W'), { id: 'a2', reason: 'username' })
  assert.deepEqual(suggestAccount(state, 'stranger'), { id: 'a1', reason: 'default' })
  // a rule that points to a removed account is ignored
  assert.deepEqual(suggestAccount(state, 'ghost'), { id: 'a1', reason: 'default' })
  assert.deepEqual(suggestAccount(parseState({}), 'x'), { id: '', reason: 'none' })
})

test('betterAccount finds the wrong-account case only', () => {
  const [one, two, three, four] = state.projects
  assert.equal(effectiveAccountId(one!, state), 'a1')
  assert.equal(betterAccount(one!, state)?.id, 'a2') // bob-w/one uses the default (bob)
  assert.equal(betterAccount(two!, state), null) // already uses bob-w
  assert.equal(betterAccount(three!, state), null) // no account is "other"
  assert.equal(betterAccount(four!, state), null) // no GitHub remote
})

test('parseRepoList keeps only usable rows; filterRepos searches name and description', () => {
  const list = parseRepoList({ repos: [{ name: 'bob/a', private: true, description: 'Tiny tool' }, { name: 'bad name/x' }, 5, { name: 7 }, { name: 'org/b' }] })
  assert.deepEqual(list.map((r) => r.name), ['bob/a', 'org/b'])
  assert.equal(list[0]!.private, true)
  assert.equal(list[1]!.description, '')
  assert.deepEqual(parseRepoList(null), [])
  assert.deepEqual(parseRepoList({ repos: 'x' }), [])
  assert.deepEqual(filterRepos(list, 'TINY').map((r) => r.name), ['bob/a'])
  assert.equal(filterRepos(list, '  ').length, 2)
})

test('isAbsolute accepts drive, network and unix paths only', () => {
  assert.ok(isAbsolute('C:\\code') && isAbsolute('d:/x') && isAbsolute('\\\\pc\\share') && isAbsolute('/home/x'))
  assert.ok(!isAbsolute('code') && !isAbsolute('..\\x') && !isAbsolute(''))
})

test('a card shows On disk when a project has that GitHub name, otherwise Private or Public', async () => {
  const { repoPill, isPicked } = await import('../../src/clone')
  const st = { projects: [{ github: 'Bob/Plain' }] } as never
  assert.equal(repoPill({ name: 'bob/plain', private: true, description: '', updated: '' }, st), 'disk')
  assert.equal(repoPill({ name: 'bob/x', private: true, description: '', updated: '' }, st), 'private')
  assert.equal(repoPill({ name: 'bob/y', private: false, description: '', updated: '' }, st), 'public')
  assert.equal(isPicked({ name: 'Bob/App', private: false, description: '', updated: '' }, 'https://github.com/bob/app.git'), true)
  assert.equal(isPicked({ name: 'bob/app', private: false, description: '', updated: '' }, ''), false)
})

test('parseRepoList keeps the updated time and treats a missing one as empty', async () => {
  const { parseRepoList } = await import('../../src/clone')
  const l = parseRepoList({ repos: [{ name: 'bob/a', updated: '2026-12-16T10:00:00Z' }, { name: 'bob/b' }] })
  assert.deepEqual(l.map((r) => r.updated), ['2026-12-16T10:00:00Z', ''])
})
