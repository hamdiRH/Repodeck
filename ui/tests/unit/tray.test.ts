import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keepInTray, sendKeepInTray } from '../../src/tray'
import { parseState } from '../../src/api/state'

test('closing keeps Repodeck in the tray only with the switch on and the icon showing', () => {
  assert.equal(keepInTray(null), false)
  assert.equal(keepInTray({ tray: true, trayKeep: true }), true)
  assert.equal(keepInTray({ tray: true, trayKeep: false }), false)
  assert.equal(keepInTray({ tray: false, trayKeep: true }), false) // no icon: a hidden window could never come back
})

test('the state says whether the tray shows, and keeping is on by default', () => {
  const s = parseState({})
  assert.equal(s.tray, false)
  assert.equal(s.trayKeep, true)
  const t = parseState({ tray: true, trayKeep: false })
  assert.equal(t.tray, true)
  assert.equal(t.trayKeep, false)
})

test('the choice is sent to the desktop program, and a browser or an error is not a problem', async () => {
  const calls: unknown[][] = []
  assert.equal(await sendKeepInTray(true, async (cmd, args) => { calls.push([cmd, args]) }), true)
  assert.deepEqual(calls, [['set_keep_in_tray', { on: true }]])
  assert.equal(await sendKeepInTray(true, null), false)
  assert.equal(await sendKeepInTray(false, async () => { throw new Error('no') }), false)
})
