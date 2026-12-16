import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseState } from '../../src/api/state'
import { accountView, accountViews, accountStats, isInactive, methodMarks } from '../../src/accounts'
import type { Health } from '../../src/health'

const state = parseState({
  profiles: [
    { id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '#7c3aed' },
    { id: 'a2', label: 'work', username: 'bob-work', name: '', email: '', sshKey: 'C:\\k', color: 'red; background:url(x)' },
  ],
  repos: [
    { path: 'C:\\a', name: 'a', account: 'a2' },
    { path: 'C:\\b', name: 'b', account: 'a2' },
    { path: 'C:\\c', name: 'c', account: 'a1' },
    { path: 'C:\\d', name: 'd', account: '' },
  ],
  default: 'a2',
})

test('a row shows initial, default flag, key and project count', () => {
  const v = accountView(state.accounts[1]!, state)
  assert.deepEqual([v.initial, v.isDefault, v.hasSsh, v.projects], ['W', true, true, 2])
  const p = accountView(state.accounts[0]!, state)
  assert.deepEqual([p.isDefault, p.hasSsh, p.projects], [false, false, 1])
})

test('only a plain #rrggbb colour is trusted', () => {
  assert.equal(accountView(state.accounts[0]!, state).color, '#7c3aed')
  assert.equal(accountView(state.accounts[1]!, state).color, '')
})

test('the default account is listed first, the rest keep their order', () => {
  assert.deepEqual(accountViews(state).map((v) => v.id), ['a2', 'a1'])
})

test('no default account means nobody is marked default; empty label falls back to the user name', () => {
  const s = parseState({ profiles: [{ id: 'x', label: '', username: 'zed' }] })
  const v = accountView(s.accounts[0]!, s)
  assert.deepEqual([v.isDefault, v.label, v.initial], [false, 'zed', 'Z'])
  assert.deepEqual(accountViews(parseState({})), [])
})

const H = (o: Partial<Health> = {}): Health => ({ login: 'ok', ssh: 'none', level: 'ok', detail: '', gcm: true, gh: false, ...o })

test('the three sign-in methods come from the last check; before a check only the SSH key is known', () => {
  assert.deepEqual(methodMarks(null, true), { https: 'wait', gh: 'wait', ssh: 'ok' })
  assert.deepEqual(methodMarks(null, false), { https: 'wait', gh: 'wait', ssh: 'off' })
  assert.deepEqual(methodMarks(H(), false), { https: 'ok', gh: 'off', ssh: 'off' })
  assert.deepEqual(methodMarks(H({ login: 'expired', level: 'bad' }), false).https, 'bad')
  assert.deepEqual(methodMarks(H({ login: 'offline', level: 'unknown' }), false).https, 'wait')
  assert.deepEqual(methodMarks(H({ gcm: false, gh: true, login: 'gh' }), false), { https: 'off', gh: 'ok', ssh: 'off' })
  assert.equal(methodMarks(H({ ssh: 'failed', level: 'bad' }), true).ssh, 'bad')
})

test('inactive means the check found a bad or missing login; unchecked and unreachable accounts count as active', () => {
  assert.equal(isInactive(null), false)
  assert.equal(isInactive(H()), false)
  assert.equal(isInactive(H({ level: 'unknown', login: 'offline' })), false)
  assert.equal(isInactive(H({ level: 'warn', login: 'missing' })), true)
  assert.equal(isInactive(H({ level: 'bad', login: 'expired' })), true)
})

test('the four numbers above the list', () => {
  const s = parseState({ profiles: [{ id: 'a', username: 'a', sshKey: 'k' }, { id: 'b', username: 'b' }, { id: 'c', username: 'c' }], default: 'a' })
  const views = accountViews(s)
  const st = accountStats(views, { a: H(), b: H({ level: 'warn', login: 'missing' }), c: null }, 7)
  assert.deepEqual(st, { accounts: 3, connected: 1, checked: 2, ssh: 1, withoutSsh: 2, projects: 7, attention: 1 })
})
