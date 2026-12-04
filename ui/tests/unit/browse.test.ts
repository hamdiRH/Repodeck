import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseListing, startFolder } from '../../src/browse'
import { Engine } from '../../src/api/engine'

test('parseListing keeps good entries and survives junk', () => {
  const l = parseListing({ path: 'C:\\code', parent: 'C:\\', roots: false, truncated: true, entries: [{ name: 'a', path: 'C:\\code\\a', dir: true }, { name: 'f.txt', path: 'C:\\code\\f.txt' }, { name: 3 }, null, 'x'] })
  assert.deepEqual(l.entries, [{ name: 'a', path: 'C:\\code\\a', dir: true }, { name: 'f.txt', path: 'C:\\code\\f.txt', dir: false }])
  assert.equal(l.truncated, true)
  assert.deepEqual(parseListing(null), { path: '', parent: '', entries: [], roots: false, truncated: false })
  assert.deepEqual(parseListing({ entries: 'x' }).entries, [])
})

test('startFolder opens at the typed folder, or the folder of a typed file, or the list of places', () => {
  assert.equal(startFolder('C:\\code\\app', 'folder'), 'C:\\code\\app')
  assert.equal(startFolder('"C:\\code"', 'folder'), 'C:\\code')
  assert.equal(startFolder('C:\\Users\\me\\.ssh\\id_ed25519', 'file'), 'C:\\Users\\me\\.ssh')
  assert.equal(startFolder('C:\\key', 'file'), 'C:\\')
  assert.equal(startFolder('/home/me/.ssh/id', 'file'), '/home/me/.ssh')
  assert.equal(startFolder('/key', 'file'), '/')
  assert.equal(startFolder('', 'folder'), '')
  assert.equal(startFolder('relative\\path', 'folder'), '')
})

test('the picture address goes through the engine and carries the token safely', () => {
  const e = new Engine({ baseUrl: 'http://127.0.0.1:4180', token: 'tok_123456789' })
  assert.equal(e.avatarUrl('bob-w'), 'http://127.0.0.1:4180/avatar?t=tok_123456789&u=bob-w')
  assert.ok(e.avatarUrl('a&b=c').includes('u=a%26b%3Dc'))
})
