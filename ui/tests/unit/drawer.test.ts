import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_HEIGHT, MIN_HEIGHT, clampHeight, linksIn, nextTab } from '../../src/drawer'
import { activeAccount } from '../../src/sidebar'
import { parseBlocks, stripAnsi } from '../../src/console'

test('clampHeight keeps the drawer usable and leaves room above it', () => {
  assert.equal(clampHeight(300, 1000), 300)
  assert.equal(clampHeight(10, 1000), MIN_HEIGHT)
  assert.equal(clampHeight(2000, 1000), 700)
  assert.equal(clampHeight(2000, 100), MIN_HEIGHT)
  assert.equal(clampHeight(NaN, 1000), DEFAULT_HEIGHT)
  assert.equal(clampHeight(NaN, 300), 210)
})
test('a tab button opens, switches or closes', () => {
  assert.equal(nextTab(null, 'activity'), 'activity')
  assert.equal(nextTab('activity', 'console'), 'console')
  assert.equal(nextTab('console', 'console'), null)
})
test('linksIn finds https links once and drops trailing punctuation', () => {
  const text = 'see https://docs.github.com/a/b#c. and https://github.com/x/y/unblock-secret/ABC, again https://docs.github.com/a/b#c. http://not-secure.example'
  assert.deepEqual(linksIn(text), ['https://docs.github.com/a/b#c', 'https://github.com/x/y/unblock-secret/ABC'])
  assert.deepEqual(linksIn('nothing here'), [])
})
test('stripAnsi removes colour codes but keeps the words', () => {
  assert.equal(stripAnsi('\u001b[1m\u001b[30m\u001b[46m RUN \u001b[49m\u001b[39m\u001b[22m v5.1.2'), ' RUN  v5.1.2')
  assert.equal(stripAnsi('\u001b[38;2;56;56;56m────\u001b[m'), '────')
  assert.equal(stripAnsi('a\u0007b\u001b]8;;https://x.example\u0007link\u001b]8;;\u0007'), 'ablink')
  assert.equal(stripAnsi('plain ✓ text'), 'plain ✓ text')
})
test('parseBlocks turns the console text into commands with their answers', () => {
  const text = '$ git fetch\nFrom github.com\n\n$ git status\n\u001b[32mclean\u001b[m\n$ git nothing\n'
  assert.deepEqual(parseBlocks(text), [
    { command: 'git fetch', output: 'From github.com' },
    { command: 'git status', output: 'clean' },
    { command: 'git nothing', output: '' },
  ])
  assert.deepEqual(parseBlocks('output before any command\n$ git x\nok'), [{ command: '', output: 'output before any command' }, { command: 'git x', output: 'ok' }])
  assert.deepEqual(parseBlocks(''), [])
})
test('activeAccount is the account of the open project, else the default', () => {
  const a = (id: string) => ({ id, label: id, username: id, name: '', email: '', sshKey: '', color: '' })
  const s = { accounts: [a('one'), a('two')], defaultAccount: 'one', projects: [{ path: 'C:\\p', account: 'two' }, { path: 'C:\\q', account: '' }] }
  assert.equal(activeAccount(s, 'C:\\p')!.id, 'two')
  assert.equal(activeAccount(s, 'C:\\q')!.id, 'one')
  assert.equal(activeAccount(s, '')!.id, 'one')
  assert.equal(activeAccount(s, 'C:\\none')!.id, 'one')
  assert.equal(activeAccount(null, ''), null)
  assert.equal(activeAccount({ ...s, defaultAccount: 'gone' }, ''), null)
})
