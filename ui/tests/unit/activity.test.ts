import { test } from 'node:test'
import assert from 'node:assert/strict'
import { activityDelay, countOf, durationText, entryText, needOutput, newestFirst, parseActivity, type Entry } from '../../src/activity'

const e = (id: number, status: Entry['status'], bytes = 0, ms = 0): Entry => ({ id, command: `git cmd${id}`, started: '', ms, status, bytes })

test('parseActivity keeps good entries and drops odd ones', () => {
  const list = parseActivity({ activity: [{ id: 1, command: 'git a', status: 'ok', ms: 5, bytes: 3, started: 'x' }, { id: 2, command: 'git b', status: 'weird' }, null, { command: 'no id', status: 'ok' }, { id: 3, command: 'git c', status: 'failed', ms: -4 }] })
  assert.deepEqual(list.map((x) => x.id), [1, 3])
  assert.equal(list[1]!.ms, 0)
  assert.deepEqual(parseActivity(null), [])
  assert.deepEqual(parseActivity({ activity: 'x' }), [])
})
test('newest first, and counts', () => {
  const list = [e(1, 'ok'), e(3, 'failed'), e(2, 'running'), e(4, 'failed')]
  assert.deepEqual(newestFirst(list).map((x) => x.id), [4, 3, 2, 1])
  assert.equal(countOf(list, 'failed'), 2)
  assert.equal(countOf(list, 'stopped'), 0)
})
test('polling is quick only while a command runs', () => {
  assert.ok(activityDelay([e(1, 'running')]) < activityDelay([e(1, 'ok')]))
})
test('durations read well', () => {
  assert.equal(durationText(12), '12 ms')
  assert.equal(durationText(2400), '2.4 s')
  assert.equal(durationText(42_000), '42 s')
  assert.equal(durationText(65_000), '1 min 5 s')
})
test('output is fetched for open commands that run or changed', () => {
  const list = [e(1, 'ok', 10), e(2, 'running', 5), e(3, 'ok', 7)]
  assert.deepEqual(needOutput([1, 2, 3, 9], list, { 1: 10, 3: 6 }), [2, 3])
  assert.deepEqual(needOutput([], list, {}), [])
})
test('entryText shows the command, how it ended and the output', () => {
  assert.equal(entryText(e(1, 'failed', 4, 1500), 'boom'), '$ git cmd1  [failed, 1.5 s]\nboom\n')
  assert.equal(entryText(e(1, 'ok'), ''), '$ git cmd1  [ok, 0 ms]\n')
})
