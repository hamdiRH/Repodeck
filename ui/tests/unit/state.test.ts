import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseState, AppStore } from '../../src/api/state'

test('parseState makes every list a list and every text a string, even from junk', () => {
  const s = parseState(null)
  assert.deepEqual([s.accounts, s.rules, s.projects, s.folders, s.favorites], [[], [], [], [], []])
  assert.equal(s.defaultAccount, '')
  assert.equal(s.autostart, false)
  const j = parseState({ profiles: 'x', repos: [null, 5, { path: 7 }], rules: [{ type: 'weird' }], folders: [1, 'a'], default: 3 })
  assert.deepEqual(j.accounts, [])
  assert.equal(j.projects.length, 1)
  assert.equal(j.projects[0]!.path, '')
  assert.equal(j.rules[0]!.type, 'folder')
  assert.deepEqual(j.folders, ['a'])
  assert.equal(j.defaultAccount, '')
})

test('parseState reads the engine answer', () => {
  const s = parseState({
    profiles: [{ id: 'a1', label: 'Work', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '#7c3aed' }],
    repos: [{ path: 'C:\\code\\one', name: 'one', github: 'bob/one', ssh: true, account: 'a1', warnings: ['w'], missing: false }],
    rules: [{ id: 'r1', type: 'owner', value: 'bob', account: 'a1' }],
    default: { id: 'a1', label: 'Work' }, favorites: ['C:\\code\\one'], autostart: true, version: '0.2.1', channel: 'stable',
  })
  assert.equal(s.accounts[0]!.username, 'bob')
  assert.equal(s.projects[0]!.ssh, true)
  assert.deepEqual(s.projects[0]!.warnings, ['w'])
  assert.equal(s.rules[0]!.type, 'owner')
  assert.equal(s.defaultAccount, 'a1')
  assert.equal(s.autostart, true)
  assert.equal(parseState({ default: 'a2' }).defaultAccount, 'a2')
})

test('the store keeps the old state when an action fails, and tells the reason', async () => {
  let fail = false
  const store = new AppStore({ call: async (name: string) => { if (fail) throw new Error('nope'); return { message: name + ' ok', profiles: [{ id: 'a1' }] } } } as never)
  const seen: boolean[] = []
  const off = store.subscribe(() => seen.push(store.get().busy))
  await store.refresh()
  assert.equal(store.get().state?.accounts.length, 1)
  assert.equal(store.get().message, 'state ok')
  fail = true
  assert.equal(await store.run('save', { x: 1 }), null)
  assert.equal(store.get().error, 'nope')
  assert.equal(store.get().state?.accounts.length, 1)
  assert.equal(store.get().busy, false)
  assert.deepEqual(seen, [true, false, true, false])
  off()
  fail = false
  await store.run('default')
  assert.equal(seen.length, 4)
  assert.equal(store.get().error, '')
})

test('an answer that is only a message (sign-in actions) does not wipe the data on screen', async () => {
  const store = new AppStore({ call: async (name: string) => (name === 'login' ? { message: 'Sign-in finished' } : { message: '', profiles: [{ id: 'a1' }] }) } as never)
  await store.refresh()
  await store.run('login', { id: 'a1' })
  assert.equal(store.get().state?.accounts.length, 1)
  assert.equal(store.get().message, 'Sign-in finished')
})

test('ask does not touch the state, and passes errors on', async () => {
  const store = new AppStore({ call: async (name: string) => { if (name === 'bad') throw new Error('nope'); return { sshKey: '/k' } } } as never)
  assert.deepEqual(await store.ask('keygen', {}), { sshKey: '/k' })
  assert.equal(store.get().state, null)
  await assert.rejects(() => store.ask('bad'), /nope/)
})
