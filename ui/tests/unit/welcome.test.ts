import { test } from 'node:test'
import assert from 'node:assert/strict'
import { STEPS, canContinueCheck, checkRows, isLast, nextStep, prevStep, shouldWelcome } from '../../src/welcome'
import { parseDashInfo } from '../../src/dashboard'
import { parseState } from '../../src/api/state'
import { hasKey } from '../../src/i18n'

const state = (o: Record<string, unknown>) => parseState({ welcome: false, profiles: [], repos: [], ...o })

test('the steps show only on a new install that has not finished them', () => {
  assert.equal(shouldWelcome(null), false)
  assert.equal(shouldWelcome(state({})), true)
  assert.equal(shouldWelcome(state({ welcome: true })), false)
  assert.equal(shouldWelcome(state({ profiles: [{ id: 'a', username: 'bob' }] })), false) // an existing user never sees them
  assert.equal(shouldWelcome(state({ repos: [{ path: 'C:\\x' }] })), false)
})

test('an engine that sends no welcome flag counts as done', () => {
  assert.equal(parseState({}).welcome, true)
  assert.equal(parseState({ welcome: false }).welcome, false)
})

test('steps go forward and back and stop at both ends', () => {
  assert.deepEqual(STEPS.map((s) => s.id), ['welcome', 'check', 'account', 'projects'])
  assert.equal(nextStep('welcome'), 'check')
  assert.equal(nextStep('projects'), 'projects')
  assert.equal(prevStep('check'), 'welcome')
  assert.equal(prevStep('welcome'), 'welcome')
  assert.equal(isLast('projects'), true)
  assert.equal(isLast('account'), false)
  for (const s of STEPS) assert.ok(hasKey(s.label), s.id)
})

const tools = parseDashInfo({ tools: [
  { id: 'git', version: '2.47.1', ok: true, path: 'C:\\Program Files\\Git\\cmd\\git.exe' },
  { id: 'gh', ok: false, note: 'not installed' },
  { id: 'credential-helper', ok: true, note: 'manager' },
] }).tools

test('the check shows Git with version and place, gh missing but optional, the credential manager found', () => {
  const rows = checkRows(tools)
  assert.deepEqual(rows.map((r) => [r.id, r.found, r.optional]), [['git', true, false], ['gh', false, true], ['gcm', true, true]])
  assert.equal(rows[0]!.detail, '2.47.1 · C:\\Program Files\\Git\\cmd\\git.exe')
  assert.equal(rows[2]!.detail, '') // the manager's own note ("manager") is never shown
  assert.equal(canContinueCheck(rows), true)
})

test('Continue is blocked only when Git is known to be missing', () => {
  const noGit = checkRows([{ id: 'git', version: '', ok: false, note: 'not installed' }])
  assert.equal(canContinueCheck(noGit), false)
  assert.equal(canContinueCheck(checkRows([])), true) // the engine could not say: do not block
})

test('a missing credential manager is a warning, not a stop', () => {
  const rows = checkRows([{ id: 'git', version: '2', ok: true, note: '' }, { id: 'credential-helper', version: '', ok: false, note: '' }])
  assert.equal(rows[2]!.found, false)
  assert.equal(canContinueCheck(rows), true)
})
