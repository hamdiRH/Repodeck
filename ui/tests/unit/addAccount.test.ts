import { test } from 'node:test'
import assert from 'node:assert/strict'
import { START, METHODS, usernameError, canLeaveStep1, canLeaveStep2, draftBody, edit, usesSsh, isNoReply, readyLines, recommendedMethod, STEP_TITLES } from '../../src/addAccount'
import { hasKey } from '../../src/i18n'

test('user name rules match the engine, case does not matter for duplicates', () => {
  assert.equal(usernameError('', []), 'add.user.empty')
  assert.equal(usernameError('   ', []), 'add.user.empty')
  for (const bad of ['a b', 'bob@example.com', '-bob', 'x'.repeat(40), '--force', 'bob;rm', 'é']) assert.equal(usernameError(bad, []), 'add.user.bad', bad)
  for (const ok of ['bob', 'Bob-1', 'a_b', 'x'.repeat(39), ' bob ']) assert.equal(usernameError(ok, []), null, ok)
  assert.equal(usernameError('BOB', ['bob']), 'add.user.taken')
  assert.equal(usernameError('bobby', ['bob']), null)
})

test('step 1 needs a valid new user name and a method', () => {
  assert.equal(canLeaveStep1(START, []), false)
  assert.equal(canLeaveStep1(edit(START, { username: 'bob' }), []), false)
  assert.equal(canLeaveStep1(edit(START, { method: 'gh' }), []), false)
  assert.equal(canLeaveStep1(edit(edit(START, { username: 'bob' }), { method: 'gh' }), []), true)
  assert.equal(canLeaveStep1(edit(edit(START, { username: 'bob' }), { method: 'gh' }), ['bob']), false)
})

test('step 2 can only be left after a successful sign-in', () => {
  assert.equal(canLeaveStep2(START), false)
  assert.equal(canLeaveStep2({ ...START, signedIn: true }), true)
})

test('the request has the user name and key but never an account id', () => {
  const b = draftBody({ ...START, username: ' bob ', sshKey: ' C:\\k ' })
  assert.deepEqual(b, { profile: { username: 'bob', sshKey: 'C:\\k' } })
  assert.ok(!('id' in b))
})

test('changing the user or the method starts the sign-in over', () => {
  const done = { ...START, method: 'ssh-new' as const, username: 'bob', sshKey: '/k', publicKey: 'ssh-ed25519 A', signedIn: true }
  const u = edit(done, { username: 'bobby' })
  assert.deepEqual([u.signedIn, u.sshKey, u.publicKey], [false, '', ''])
  const m = edit(done, { method: 'ssh-existing' })
  assert.deepEqual([m.signedIn, m.sshKey, m.publicKey], [false, '', ''])
  const same = edit(done, { username: 'bob', method: 'ssh-new' })
  assert.deepEqual([same.signedIn, same.sshKey], [true, '/k'])
})

test('typing another key path only clears "signed in"', () => {
  const done = { ...START, method: 'ssh-existing' as const, username: 'bob', sshKey: '/k', signedIn: true }
  const e = edit(done, { sshKey: '/other' })
  assert.deepEqual([e.signedIn, e.sshKey, e.username], [false, '/other', 'bob'])
})

test('there are four methods, each with text keys that exist, and two use SSH', () => {
  assert.equal(METHODS.length, 4)
  for (const m of METHODS) assert.ok(hasKey(m.title) && hasKey(m.body), m.id)
  assert.deepEqual(METHODS.filter((m) => usesSsh(m.id)).map((m) => m.id), ['ssh-new', 'ssh-existing'])
  assert.equal(usesSsh(null), false)
})

test('every error key from usernameError exists', () => {
  for (const u of ['', '-x', 'bob']) { const k = usernameError(u, ['bob']); if (k) assert.ok(hasKey(k), k) }
})

test('step 3 needs a commit name and a real-looking email', async () => {
  const { identityError, canLeaveStep3 } = await import('../../src/addAccount')
  const d = { ...START, name: '', email: '' }
  assert.equal(identityError(d), 'add.name.empty')
  assert.equal(identityError({ ...d, name: 'Bob' }), 'add.email.bad')
  for (const bad of ['bob', 'bob@', '@x.dev', 'a b@x.dev', 'a@b@c']) assert.equal(identityError({ ...d, name: 'Bob', email: bad }), 'add.email.bad', bad)
  assert.equal(identityError({ ...d, name: ' Bob ', email: ' 12345+bob@users.noreply.github.com ' }), null)
  assert.equal(canLeaveStep3({ ...d, name: 'Bob', email: 'b@x.dev' }), true)
  assert.equal(canLeaveStep3(d), false)
})

test('saveBody trims, uses the user name as label, and keeps the key only for SSH methods', async () => {
  const { saveBody } = await import('../../src/addAccount')
  const base = { ...START, username: ' bob ', name: ' Bob ', email: ' b@x.dev ', sshKey: '/k', color: '#22d3ee' }
  assert.deepEqual(saveBody({ ...base, method: 'ssh-new' }).profile, { label: 'bob', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '/k', color: '#22d3ee' })
  assert.equal(saveBody({ ...base, method: 'browser' }).profile.sshKey, '')
  assert.equal(saveBody({ ...base, method: 'gh', label: ' Work ' }).profile.label, 'Work')
  assert.ok(!('id' in saveBody(base).profile))
})

test('the colours are exactly the ones the engine accepts', async () => {
  const { COLORS } = await import('../../src/addAccount')
  const { readFileSync } = await import('node:fs')
  const go = readFileSync(new URL('../../../engine/daily.go', import.meta.url), 'utf8')
  const list = /var accountColors = \[\]string\{([^}]*)\}/.exec(go)![1]!.match(/#[0-9a-f]{6}/g)
  assert.deepEqual([...COLORS], list)
})

test('the recommended way is GitHub CLI when gh is installed, the browser otherwise', () => {
  assert.equal(recommendedMethod(true), 'gh')
  assert.equal(recommendedMethod(false), 'browser')
  assert.equal(METHODS[0]!.id, 'gh')
})

test('the no-reply box is on exactly for a GitHub no-reply address', () => {
  assert.equal(isNoReply('12345+bob@users.noreply.github.com'), true)
  assert.equal(isNoReply(' bob@users.noreply.github.com '), true)
  assert.equal(isNoReply('bob@example.com'), false)
  assert.equal(isNoReply(''), false)
})

test('the ready screen lists sign-in and identity, the default, and the optional SSH hint only without SSH', () => {
  const base = { ...START, username: 'bob' }
  assert.deepEqual(readyLines({ ...base, method: 'gh' }).map((l) => l.key), ['add.ready.gh', 'add.ready.identity', 'add.ready.noSsh'])
  assert.deepEqual(readyLines({ ...base, method: 'browser', makeDefault: true }).map((l) => [l.key, l.ok]), [['add.ready.browser', true], ['add.ready.identity', true], ['add.ready.default', true], ['add.ready.noSsh', false]])
  assert.deepEqual(readyLines({ ...base, method: 'ssh-new' }).map((l) => l.key), ['add.ready.ssh', 'add.ready.identity'])
})

test('every step has a title text', () => {
  for (const n of [1, 2, 3, 4] as const) assert.ok(hasKey(STEP_TITLES[n]))
})
