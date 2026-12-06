import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildResult, conflictFiles, hasMarkers, isConflictOp, lines, mineIsOurs, nextUndecided, parseConflictText, region, sides, undecided } from '../../src/conflicts'
import { en } from '../../src/i18n/en'
import { continueKey, opKey, readyKey } from '../../src/conflicts'
import { parseWorkspace } from '../../src/workspace'

const TWO = ['top', '<<<<<<< HEAD', 'ours 1', '=======', 'theirs 1', '>>>>>>> c1', 'middle', '<<<<<<< HEAD', 'ours 2', 'a2', '=======', 'theirs 2', '>>>>>>> c1', 'end', ''].join('\n')

test('parseConflictText finds each conflict, its two sides and the branch name', () => {
  const p = parseConflictText(TWO)!
  assert.equal(p.count, 2)
  assert.equal(p.eol, '\n')
  assert.equal(p.finalEol, true)
  const hunks = p.segs.filter((s) => s.kind === 'conflict')
  assert.deepEqual((hunks[0] as { ours: string[] }).ours, ['ours 1'])
  assert.deepEqual((hunks[1] as { ours: string[] }).ours, ['ours 2', 'a2'])
  assert.equal((hunks[0] as { theirsLabel: string }).theirsLabel, 'c1')
  assert.equal((hunks[0] as { oursLabel: string }).oursLabel, 'HEAD')
})

test('with no choices the result is the file exactly as Git wrote it', () => {
  const p = parseConflictText(TWO)!
  assert.equal(buildResult(p, [], 'merge'), TWO)
  assert.equal(hasMarkers(buildResult(p, [], 'merge')), true)
})

test('choices build the result; both keeps my lines first', () => {
  const p = parseConflictText(TWO)!
  assert.equal(buildResult(p, ['mine', 'theirs'], 'merge'), 'top\nours 1\nmiddle\ntheirs 2\nend\n')
  assert.equal(buildResult(p, ['both', 'both'], 'merge'), 'top\nours 1\ntheirs 1\nmiddle\nours 2\na2\ntheirs 2\nend\n')
  assert.equal(hasMarkers(buildResult(p, ['mine', 'theirs'], 'merge')), false)
  // one conflict decided, the other still has its markers
  assert.equal(hasMarkers(buildResult(p, ['mine'], 'merge')), true)
})

test('during a rebase "my version" is Git\'s other side, the same as in the engine', () => {
  assert.equal(mineIsOurs('merge'), true)
  assert.equal(mineIsOurs('cherry-pick'), true)
  assert.equal(mineIsOurs('rebase'), false)
  assert.equal(mineIsOurs(''), false)
  const p = parseConflictText(TWO)!
  assert.equal(buildResult(p, ['mine', 'mine'], 'rebase'), 'top\ntheirs 1\nmiddle\ntheirs 2\nend\n')
  const h = p.segs.find((s) => s.kind === 'conflict')!
  if (h.kind !== 'conflict') throw new Error('x')
  assert.deepEqual(sides(h, 'merge'), { mine: ['ours 1'], theirs: ['theirs 1'], theirsName: 'c1' })
  assert.deepEqual(sides(h, 'rebase'), { mine: ['theirs 1'], theirs: ['ours 1'], theirsName: '' }) // HEAD is not a name worth showing
})

test('Windows line endings and a missing final newline are kept', () => {
  const crlf = '<<<<<<< HEAD\r\na\r\n=======\r\nb\r\n>>>>>>> x\r\nz\r\n'
  const p = parseConflictText(crlf)!
  assert.equal(p.eol, '\r\n')
  assert.equal(buildResult(p, ['theirs'], 'merge'), 'b\r\nz\r\n')
  const bare = '<<<<<<< HEAD\na\n=======\nb\n>>>>>>> x\nlast'
  const q = parseConflictText(bare)!
  assert.equal(q.finalEol, false)
  assert.equal(buildResult(q, ['mine'], 'merge'), 'a\nlast')
})

test('markers from diff3 keep the base out of the two sides', () => {
  const text = '<<<<<<< HEAD\nmine\n||||||| base\noriginal\n=======\ntheirs\n>>>>>>> x\n'
  const p = parseConflictText(text)!
  assert.equal(buildResult(p, ['both'], 'merge'), 'mine\ntheirs\n')
  assert.equal(buildResult(p, [], 'merge'), text)
})

test('broken or missing markers are not guessed at', () => {
  assert.equal(parseConflictText(''), null)
  assert.equal(parseConflictText('nothing here\n'), null)
  assert.equal(parseConflictText('<<<<<<< HEAD\na\n=======\nb\n'), null) // never closed
  assert.equal(parseConflictText('<<<<<<< HEAD\na\n>>>>>>> x\n'), null) // no middle
  assert.equal(parseConflictText('a\n>>>>>>> x\n'), null) // closing without opening
  assert.equal(parseConflictText('<<<<<<< HEAD\n<<<<<<< HEAD\na\n=======\nb\n>>>>>>> x\n'), null)
  // a line of equals signs in normal text (a Markdown title) is just text
  assert.equal(parseConflictText('Title\n=======\n<<<<<<< HEAD\na\n=======\nb\n>>>>>>> x\n')!.count, 1)
})

test('lines numbers each version separately and marks which lines belong to which conflict', () => {
  const p = parseConflictText(TWO)!
  const mine = lines(p, 'mine', [], 'merge')
  assert.deepEqual(mine.map((l) => l.text), ['top', 'ours 1', 'middle', 'ours 2', 'a2', 'end'])
  assert.deepEqual(mine.map((l) => l.n), [1, 2, 3, 4, 5, 6])
  assert.deepEqual(mine.map((l) => l.hunk), [-1, 0, -1, 1, 1, -1])
  const theirs = lines(p, 'theirs', [], 'merge')
  assert.deepEqual(theirs.map((l) => l.text), ['top', 'theirs 1', 'middle', 'theirs 2', 'end'])
})

test('region cuts out one conflict with a little context', () => {
  const p = parseConflictText(TWO)!
  const all = lines(p, 'mine', [], 'merge')
  assert.deepEqual(region(all, 1, 1).map((l) => l.text), ['middle', 'ours 2', 'a2', 'end'])
  assert.deepEqual(region(all, 0, 1).map((l) => l.text), ['top', 'ours 1', 'middle'])
  assert.ok(region(all, 9).length > 0)
})

test('undecided and nextUndecided walk through what is left, and wrap round', () => {
  const p = parseConflictText(TWO)!
  assert.deepEqual(undecided(p, []), [0, 1])
  assert.deepEqual(undecided(p, ['mine']), [1])
  assert.equal(nextUndecided(p, ['mine'], 0), 1)
  assert.equal(nextUndecided(p, [undefined, 'both'], 1), 0)
  assert.equal(nextUndecided(p, ['mine', 'both'], 1), 1) // nothing left: stay
})

test('only unmerged files are listed, and only real operations get the screen', () => {
  const l = parseWorkspace({ view: { branch: 'main', operation: 'merge', changes: [{ path: 'a', code: 'U' }, { path: 'b', code: 'M' }, { path: 'c', code: 'U' }] } })
  if (l.kind !== 'view') throw new Error('view')
  assert.deepEqual(conflictFiles(l.view).map((c) => c.path), ['a', 'c'])
  for (const op of ['merge', 'rebase', 'cherry-pick', 'revert']) assert.equal(isConflictOp(op), true)
  assert.equal(isConflictOp(''), false)
  assert.equal(isConflictOp('bisect'), false)
})

test('every operation has words for the banner, Abort and Continue', () => {
  for (const op of ['merge', 'rebase', 'cherry-pick', 'revert', 'bisect']) {
    for (const what of ['abort', 'banner'] as const) assert.ok((en as Record<string, string>)[opKey(op, what)], `${op} ${what}`)
    assert.ok((en as Record<string, string>)[`${continueKey(op)}.one`] && (en as Record<string, string>)[`${continueKey(op)}.other`] && (en as Record<string, string>)[readyKey(op)], `${op} continue`)
  }
})
