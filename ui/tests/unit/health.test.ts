import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkAccount, classifyVerifyError, levelOf, parseConnections, LOGIN_TEXT, SSH_TEXT, type Connections } from '../../src/health'
import { hasKey } from '../../src/i18n'
import type { Account } from '../../src/api/state'

const acct = (o: Partial<Account> = {}): Account => ({ id: 'a1', label: 'Bob', username: 'Bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '', ...o })
const conn = (o: Partial<Connections> = {}): Connections => ({ gcmAvailable: true, gcm: ['bob'], ghInstalled: true, gh: [], ...o })
const recorder = (answers: Record<string, 'ok' | string>) => {
  const calls: [string, Record<string, unknown> | undefined][] = []
  const ask = async (action: string, body?: Record<string, unknown>) => {
    calls.push([action, body])
    const a = answers[action]
    if (a === undefined || a === 'ok') return {}
    throw new Error(a)
  }
  return { ask, calls }
}

test('engine texts are told apart', () => {
  assert.equal(classifyVerifyError('the saved login has expired, sign out and sign in again'), 'expired')
  assert.equal(classifyVerifyError('no saved login for bob, click Sign in'), 'missing')
  assert.equal(classifyVerifyError('could not reach GitHub: dial tcp'), 'offline')
  assert.equal(classifyVerifyError('GitHub answered 500 Internal Server Error'), 'failed')
  assert.equal(classifyVerifyError('EXPIRED'), 'expired')
})

test('parseConnections keeps only lower-case names and never needs a token', () => {
  const c = parseConnections({ gcmAvailable: true, gcm: ['bob', 7], gh: { Alice: true, carol: false }, ghInstalled: true, ghActive: 'alice' })
  assert.deepEqual(c, { gcmAvailable: true, gcm: ['bob'], ghInstalled: true, gh: ['alice'] })
  assert.deepEqual(parseConnections(null), { gcmAvailable: false, gcm: [], ghInstalled: false, gh: [] })
  assert.deepEqual(parseConnections({ gh: ['x'] }).gh, [])
})

test('a saved login that GitHub accepts is ok, and the check names the account by id', async () => {
  const r = recorder({})
  const h = await checkAccount(r.ask, conn(), acct(), { ssh: false })
  assert.deepEqual([h.login, h.ssh, h.level], ['ok', 'none', 'ok'])
  assert.deepEqual(r.calls, [['verify', { id: 'a1' }]])
})

test('an expired login is bad and keeps the engine text as detail', async () => {
  const h = await checkAccount(recorder({ verify: 'the saved login has expired, sign out and sign in again' }).ask, conn(), acct(), { ssh: false })
  assert.deepEqual([h.login, h.level], ['expired', 'bad'])
  assert.match(h.detail, /expired/)
})

test('no saved login: a warning, and GitHub is not asked', async () => {
  const r = recorder({})
  const h = await checkAccount(r.ask, conn({ gcm: [] }), acct(), { ssh: false })
  assert.deepEqual([h.login, h.level], ['missing', 'warn'])
  assert.deepEqual(r.calls, [])
})

test('offline is unknown, not bad', async () => {
  const h = await checkAccount(recorder({ verify: 'could not reach GitHub: x' }).ask, conn(), acct(), { ssh: false })
  assert.deepEqual([h.login, h.level], ['offline', 'unknown'])
})

test('a GitHub CLI login counts; an SSH-only account has no login to check', async () => {
  const r = recorder({})
  assert.equal((await checkAccount(r.ask, conn({ gcm: [], gh: ['bob'] }), acct(), { ssh: false })).login, 'gh')
  const s = await checkAccount(r.ask, conn({ gcm: [] }), acct({ sshKey: '/k' }), { ssh: false })
  assert.deepEqual([s.login, s.ssh, s.level], ['none', 'untested', 'ok'])
  assert.deepEqual(r.calls, [])
})

test('the SSH key is tested only when asked, and a failure is bad', async () => {
  const quiet = recorder({ 'test-ssh': 'SSH check failed' })
  assert.equal((await checkAccount(quiet.ask, conn(), acct({ sshKey: '/k' }), { ssh: false })).ssh, 'untested')
  assert.ok(!quiet.calls.some(([a]) => a === 'test-ssh'))
  const bad = await checkAccount(recorder({ 'test-ssh': 'SSH check failed:\nPermission denied' }).ask, conn(), acct({ sshKey: '/k' }), { ssh: true })
  assert.deepEqual([bad.login, bad.ssh, bad.level], ['ok', 'failed', 'bad'])
  assert.match(bad.detail, /Permission denied/)
  const good = await checkAccount(recorder({}).ask, conn(), acct({ sshKey: '/k' }), { ssh: true })
  assert.deepEqual([good.ssh, good.level], ['ok', 'ok'])
})

test('levels', () => {
  assert.equal(levelOf('ok', 'ok'), 'ok')
  assert.equal(levelOf('missing', 'none'), 'warn')
  assert.equal(levelOf('ok', 'failed'), 'bad')
  assert.equal(levelOf('failed', 'none'), 'bad')
})

test('every state has text that exists', () => {
  for (const k of Object.values(LOGIN_TEXT)) assert.ok(hasKey(k), k)
  for (const k of Object.values(SSH_TEXT)) if (k) assert.ok(hasKey(k), k)
})
