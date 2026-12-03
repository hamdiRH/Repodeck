import { test } from 'node:test'
import assert from 'node:assert/strict'
import { START, METHODS, usernameError, canLeaveStep1, canLeaveStep2, draftBody, edit, usesSsh } from '../../src/addAccount'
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
