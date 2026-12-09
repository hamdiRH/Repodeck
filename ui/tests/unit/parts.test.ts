import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addPick, changeCount, chosenCount, clearFile, isStale, pickOf, prune, removePick, sameBody, toParts, type PartsMap } from '../../src/parts'

const H1 = '@@ -1,3 +1,3 @@\n a\n-b\n+B\n c'
const H2 = '@@ -9,3 +9,4 @@\n x\n+y\n+z\n w'

test('changeCount counts + and - lines after the header', () => {
  assert.equal(changeCount(H1), 2)
  assert.equal(changeCount(H2), 2)
  assert.equal(changeCount('@@ -1 +1 @@'), 0)
})
test('hunks match even when spaces at the end of a line differ', () => {
  assert.ok(sameBody('@@ -1 +1 @@\n-a  \n+b', '@@ -1 +1 @@\n-a\n+b'))
  assert.ok(!sameBody(H1, H2))
})
test('addPick keeps a hunk once and joins its lines; the whole hunk wins', () => {
  let m: PartsMap = {}
  m = addPick(m, 'f', H1, [2], 4)
  m = addPick(m, 'f', H1, [3], 4)
  assert.deepEqual(m.f!.picks, [{ body: H1, lines: [2, 3] }])
  m = addPick(m, 'f', H2, [], 4)
  assert.equal(m.f!.picks.length, 2)
  m = addPick(m, 'f', H1, [], 4)
  assert.deepEqual(pickOf(m, 'f', H1)!.lines, [])
  assert.equal(chosenCount(m.f!), 4)
  assert.equal(m.f!.total, 4)
})
test('chosenCount counts chosen lines, or all changes of a whole hunk', () => {
  const m = addPick(addPick({}, 'f', H1, [2], 9), 'f', H2, [], 9)
  assert.equal(chosenCount(m.f!), 3)
})
test('removePick and clearFile drop the file when nothing is left', () => {
  let m = addPick(addPick({}, 'f', H1, [], 4), 'f', H2, [], 4)
  m = removePick(m, 'f', H1)
  assert.equal(m.f!.picks.length, 1)
  assert.deepEqual(removePick(m, 'f', H2), {})
  assert.deepEqual(clearFile(m, 'f'), {})
  assert.equal(clearFile(m, 'zzz'), m)
  assert.equal(removePick(m, 'zzz', H1), m)
})
test('prune forgets hunks that are gone and refreshes the total', () => {
  const m = addPick(addPick({}, 'f', H1, [], 4), 'f', H2, [], 4)
  assert.equal(prune(m, 'f', [H1, H2], 4), m)
  const p = prune(m, 'f', [H2], 2)
  assert.deepEqual(p.f!.picks.map((x) => x.body), [H2])
  assert.equal(p.f!.total, 2)
  assert.deepEqual(prune(m, 'f', ['@@ -50 +50 @@\n-q\n+r'], 2), {})
  assert.equal(prune(m, 'other', [H1], 1), m)
})
test('toParts sends only ticked files that have parts', () => {
  const m = addPick(addPick({}, 'a', H1, [2], 4), 'b', H2, [], 2)
  assert.deepEqual(toParts(m, ['a', 'c']), [{ file: 'a', hunks: [{ body: H1, lines: [2] }] }])
  assert.deepEqual(toParts(m, []), [])
})
test('isStale recognises the engine messages', () => {
  assert.ok(isStale('f.txt changed since it was shown, refresh and try again'))
  assert.ok(isStale('the change no longer fits f.txt'))
  assert.ok(!isStale('write a commit title'))
})
