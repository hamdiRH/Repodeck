import { test } from 'node:test'
import assert from 'node:assert/strict'
import { menuFor, clampPosition, nextIndex } from '../../src/commitmenu'
import type { Commit, WorkView } from '../../src/workspace'

const c = (hash: string, parents: string[] = ['p']): Commit => ({ hash, parents, author: 'A', date: '', email: '', refs: [], subject: 's', col: 0, lines: [] })
const view = (over: Partial<WorkView> = {}): WorkView => ({ branch: 'main', head: 'h'.repeat(40), operation: '', ...over }) as WorkView
const blocked = (items: ReturnType<typeof menuFor>, id: string) => items.find((i) => i.id === id)!.blocked

test('an older commit allows every Git choice', () => {
  const items = menuFor(c('a'.repeat(40)), view(), 'o/r')
  assert.equal(items.length, 10)
  assert.ok(items.every((i) => i.blocked === ''))
})
test('the commit you are on cannot be checked out, picked or reset to', () => {
  const h = 'h'.repeat(40)
  const items = menuFor(c(h), view(), 'o/r')
  for (const id of ['checkout', 'cherry-pick', 'reset-keep', 'reset-soft']) assert.equal(blocked(items, id), 'cmenu.block.here')
  assert.equal(blocked(items, 'revert'), '')
  assert.equal(blocked(items, 'create-branch'), '')
})
test('a running operation blocks every write choice but not copying', () => {
  const items = menuFor(c('a'.repeat(40)), view({ operation: 'rebase' }), 'o/r')
  for (const i of items.filter((x) => x.group === 'git')) assert.equal(i.blocked, 'cmenu.block.operation')
  assert.equal(blocked(items, 'copy-hash'), '')
  assert.equal(blocked(items, 'copy-message'), '')
})
test('a detached HEAD cannot pick, revert or reset but can branch and tag', () => {
  const items = menuFor(c('a'.repeat(40)), view({ branch: '' }), 'o/r')
  for (const id of ['cherry-pick', 'revert', 'reset-keep', 'reset-soft']) assert.equal(blocked(items, id), 'cmenu.block.detached')
  assert.equal(blocked(items, 'tag'), '')
  assert.equal(blocked(items, 'checkout'), '')
})
test('merge commits cannot be picked or reverted here', () => {
  const items = menuFor(c('a'.repeat(40), ['p', 'q']), view(), 'o/r')
  assert.equal(blocked(items, 'cherry-pick'), 'cmenu.block.merge')
  assert.equal(blocked(items, 'revert'), 'cmenu.block.merge')
  assert.equal(blocked(items, 'reset-keep'), '')
})
test('open on GitHub needs a GitHub project', () => {
  assert.equal(blocked(menuFor(c('a'), view(), ''), 'open-github'), 'cmenu.block.github')
})
test('clampPosition keeps the menu in the window', () => {
  assert.deepEqual(clampPosition(10, 10, 200, 300, 1000, 800), { left: 10, top: 10 })
  assert.deepEqual(clampPosition(950, 790, 200, 300, 1000, 800), { left: 796, top: 496 })
  assert.deepEqual(clampPosition(-5, -5, 200, 300, 1000, 800), { left: 4, top: 4 })
})
test('nextIndex skips blocked items and wraps', () => {
  const items = [{ blocked: '' }, { blocked: 'x' }, { blocked: '' }, { blocked: 'x' }]
  assert.equal(nextIndex(items, 0, 1), 2)
  assert.equal(nextIndex(items, 2, 1), 0)
  assert.equal(nextIndex(items, 0, -1), 2)
  assert.equal(nextIndex([{ blocked: 'x' }], 0, 1), -1)
})
