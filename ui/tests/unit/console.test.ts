import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appendOutput, commandProblem, parseChunk, parsePatchAnswer, patchBlocker, patchFileProblem, pollDelay, prBlocker, remember, stepHistory, toBase64, MAX_PATCH } from '../../src/console'
import { parseWorkspace, type WorkView } from '../../src/workspace'

const view = (over: Record<string, unknown> = {}): WorkView => {
  const l = parseWorkspace({ view: { branch: 'main', head: 'h1', upstream: 'origin/main', ...over } })
  if (l.kind !== 'view') throw new Error('view expected')
  return l.view
}

test('a console answer is read safely', () => {
  assert.deepEqual(parseChunk({ text: 'hi', offset: 2, running: true }), { text: 'hi', offset: 2, running: true })
  assert.deepEqual(parseChunk(null), { text: '', offset: 0, running: false })
  assert.deepEqual(parseChunk({ text: 5, offset: -1, running: 'yes' }), { text: '', offset: 0, running: false })
})

test('output is cut from the start when too long', () => {
  assert.equal(appendOutput('abc', 'def', 4), 'cdef')
  assert.equal(appendOutput('a', 'b'), 'ab')
})

test('it asks faster while a command runs', () => {
  assert.ok(pollDelay(true) < pollDelay(false))
})

test('typed commands are remembered without repeats or empties and walk with Up and Down', () => {
  let h: string[] = []
  h = remember(h, ' git status ')
  h = remember(h, 'git status')
  h = remember(h, '   ')
  h = remember(h, 'ls')
  assert.deepEqual(h, ['git status', 'ls'])
  assert.deepEqual(remember(['a', 'b'], 'c', 2), ['b', 'c'])
  let s = stepHistory(h, -1, 'up'); assert.deepEqual(s, { at: 1, text: 'ls' })
  s = stepHistory(h, s.at, 'up'); assert.deepEqual(s, { at: 0, text: 'git status' })
  s = stepHistory(h, s.at, 'up'); assert.deepEqual(s, { at: 0, text: 'git status' })
  s = stepHistory(h, s.at, 'down'); assert.deepEqual(s, { at: 1, text: 'ls' })
  s = stepHistory(h, s.at, 'down'); assert.deepEqual(s, { at: -1, text: '' })
  assert.deepEqual(stepHistory([], -1, 'up'), { at: -1, text: '' })
})

test('the command box wants one real line', () => {
  assert.equal(commandProblem('git log'), '')
  assert.equal(commandProblem('  '), 'console.empty')
  assert.equal(commandProblem('a\nb'), 'console.oneline')
})

test('Pull request needs a branch that GitHub knows', () => {
  assert.equal(prBlocker(view()), '')
  assert.equal(prBlocker(view({ branch: '' })), 'pr.block.detached')
  assert.equal(prBlocker(view({ upstream: '' })), 'pr.block.publish')
})

test('a patch cannot be applied in the middle of an operation, or when empty or huge', () => {
  assert.equal(patchBlocker(view()), '')
  assert.equal(patchBlocker(view({ operation: 'merge' })), 'patch.operation')
  assert.equal(patchFileProblem('a.patch', 10), '')
  assert.equal(patchFileProblem('a.patch', 0), 'patch.empty')
  assert.equal(patchFileProblem('a.patch', MAX_PATCH + 1), 'patch.big')
})

test('the patch answer is read safely', () => {
  assert.deepEqual(parsePatchAnswer({ files: ['a', 3, 'b'], message: 'ok' }), { files: ['a', 'b'], message: 'ok', problem: null })
  assert.equal(parsePatchAnswer({ problem: { title: 'T' } }).problem?.title, 'T')
  assert.deepEqual(parsePatchAnswer(7), { files: [], message: '', problem: null })
})

test('large files turn into base64 without trouble', () => {
  const bytes = new Uint8Array(100_000).fill(65)
  assert.equal(Buffer.from(toBase64(bytes), 'base64').length, 100_000)
  assert.equal(toBase64(new TextEncoder().encode('hi')), 'aGk=')
})
