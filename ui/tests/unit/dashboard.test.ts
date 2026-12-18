import { test } from 'node:test'
import assert from 'node:assert/strict'
import { accountsAttention, agoAt, doFromHash, healthRows, needsYou, parseDashInfo, projectsToShow, statsOf, toneOf, warningsIn, type Tool } from '../../src/dashboard'
import type { AppState, Project } from '../../src/api/state'
import type { GitInfo } from '../../src/projects'
import type { UpdateState } from '../../src/api/update'

const p = (name: string, o: Partial<Project> = {}): Project => ({ path: `C:\\code\\${name}`, name, github: `bob/${name}`, ssh: false, account: '', warnings: [], missing: false, ...o })
const g = (o: Partial<GitInfo> = {}): GitInfo => ({ branch: 'main', changed: 0, ahead: 0, behind: 0, upstream: true, error: false, ...o })
const state = (projects: Project[], o: Partial<AppState> = {}): AppState => ({ accounts: [{ id: 'a1', label: 'P', username: 'Bob', name: '', email: '', sshKey: '', color: '' }], rules: [], projects, folders: [], favorites: [], opened: {}, tags: {}, collections: [], defaultAccount: 'a1', warning: '', theme: '', view: '', lang: '', tab: '', cloneDir: '', scanDepth: 5, autostart: false, welcome: true, trayKeep: true, tray: false, terminal: '', editor: 'code', editorPath: '', gitFound: true, gitExe: '', updateAuto: true, cmderPath: '', version: '', buildId: '', channel: '', ...o })
const key = (x: Project) => x.path

test('the engine answer is cleaned: unknown tools and commits without a hash are dropped, odd values become safe ones', () => {
  const r = parseDashInfo({ tools: [{ id: 'git', version: '2.47.0', ok: true, note: '' }, { id: 'toaster', ok: true }, { id: 'gh', ok: 'yes' }, 5], recent: [{ hash: 'a'.repeat(40), path: 'P', name: 'n', author: 'Ann', email: 'a@b', subject: 's', at: 5 }, { subject: 'no hash' }, { hash: 'b', at: 'soon' }] })
  assert.deepEqual(r.tools.map((x) => [x.id, x.ok]), [['git', true], ['gh', false]])
  assert.equal(r.recent.length, 2)
  assert.equal(r.recent[1]!.at, 0)
  assert.deepEqual(parseDashInfo(null), { tools: [], recent: [] })
  assert.deepEqual(parseDashInfo('x'), { tools: [], recent: [] })
})

test('numbers: accounts, projects, to pull and to push, and the projects that need you', () => {
  const list = [p('a'), p('b'), p('c'), p('d', { missing: true }), p('e', { github: '' })]
  const git = { [key(list[0]!)]: g({ changed: 2 }), [key(list[1]!)]: g({ behind: 3 }), [key(list[2]!)]: g({ ahead: 1 }), [key(list[4]!)]: g({ ahead: 2, behind: 1 }) }
  const s = statsOf(state(list), git)
  assert.deepEqual([s.accounts, s.projects, s.onGithub, s.missing, s.toPull, s.toPush, s.attention], [1, 5, 4, 1, 2, 2, 4])
  assert.equal(s.checked, true)
  assert.equal(statsOf(state([p('a')]), {}).checked, false)
  assert.equal(statsOf(state([]), {}).checked, true)
})

test('a broken status read does not count as something to pull or push', () => {
  const s = statsOf(state([p('a')]), { [key(p('a'))]: g({ error: true, behind: 9, ahead: 9 }) })
  assert.deepEqual([s.toPull, s.toPush, s.attention], [0, 0, 1])
})

test('the project list shows favourites first, then those that need you, then the rest by name, at most the asked number', () => {
  const list = [p('zulu'), p('alpha'), p('mike'), p('bravo'), p('echo')]
  const git = { [key(list[2]!)]: g({ changed: 1 }) }
  const st = state(list, { favorites: [key(list[0]!)] })
  assert.deepEqual(projectsToShow(st, git, 4).map((x) => x.name), ['zulu', 'mike', 'alpha', 'bravo'])
  assert.equal(projectsToShow(st, git, 2).length, 2)
  assert.deepEqual(projectsToShow(state([]), {}, 4), [])
})

test('status kinds map to a tone and to "needs you"', () => {
  assert.deepEqual((['clean', 'changed', 'behind', 'ahead', 'missing', 'error', 'unknown'] as const).map(toneOf), ['ok', 'warn', 'warn', 'info', 'bad', 'bad', 'info'])
  assert.deepEqual((['clean', 'changed', 'behind', 'ahead', 'missing', 'error', 'unknown'] as const).map(needsYou), [false, true, true, false, true, true, false])
})

test('accounts that need a look are the bad and warn levels only', () => {
  assert.equal(accountsAttention(['ok', 'bad', 'warn', 'unknown', 'ok']), 2)
  assert.equal(accountsAttention([]), 0)
})

const TOOLS: Tool[] = [
  { id: 'git', version: '2.47.0', ok: true, note: '' },
  { id: 'gh', version: '2.76.0', ok: true, note: '' },
  { id: 'ssh-agent', version: '', ok: true, note: '2 keys' },
  { id: 'credential-helper', version: '', ok: true, note: 'manager' },
]
const CONN = { gcmAvailable: true, gcm: ['bob'], ghInstalled: true, gh: [] }
const CURRENT: UpdateState = { step: 'current', version: '0.5.0' }

test('health rows: everything healthy', () => {
  const rows = healthRows(TOOLS, CONN, state([]), CURRENT)
  assert.deepEqual(rows.map((r) => [r.id, r.tone]), [['git', 'ok'], ['gh', 'ok'], ['credential-helper', 'ok'], ['ssh-agent', 'ok'], ['updates', 'ok']])
  assert.deepEqual(rows[0]!.value, { raw: '2.47.0' })
  assert.deepEqual(rows[1]!.value, { raw: 'gh 2.76.0' })
  assert.deepEqual(rows[2]!.value, { key: 'dash.h.signedin.one', params: { n: 1 } }) // the account name is compared without case
  assert.deepEqual(rows[3]!.value, { key: 'dash.h.keys.other', params: { n: 2 } })
  assert.equal(warningsIn(rows), 0)
})

test('health rows: problems are warnings, and Git itself missing is bad', () => {
  const tools: Tool[] = [{ id: 'git', version: '', ok: false, note: 'not installed' }, { id: 'gh', version: '', ok: false, note: 'not installed' }, { id: 'ssh-agent', version: '', ok: false, note: 'not running' }, { id: 'credential-helper', version: '', ok: false, note: '' }]
  const rows = healthRows(tools, CONN, state([]), CURRENT)
  assert.deepEqual(rows.map((r) => r.tone), ['bad', 'warn', 'warn', 'warn', 'ok'])
  assert.equal(warningsIn(rows), 4)
  assert.equal(rows[3]!.pill, 'dash.h.start')
})

test('health rows: one key, no keys, and a helper without a count while the logins are not read yet', () => {
  const one = healthRows(TOOLS.map((x) => x.id === 'ssh-agent' ? { ...x, note: '1 key' } : x), null, state([]), CURRENT)
  assert.deepEqual(one[3]!.value, { key: 'dash.h.keys.one', params: { n: 1 } })
  assert.deepEqual(one[2]!.value, { raw: 'manager' })
  const none = healthRows(TOOLS.map((x) => x.id === 'ssh-agent' ? { ...x, note: 'no keys' } : x), CONN, state([]), CURRENT)
  assert.deepEqual(none[3]!.value, { key: 'dash.h.nokeys' })
})

test('health rows: before the answer comes they say Checking, after a failed answer they say Unavailable', () => {
  assert.deepEqual(healthRows([], null, state([]), { step: 'idle' }, false).map((r) => r.pill), ['dash.h.checking', 'dash.h.checking', 'dash.h.checking', 'dash.h.checking', 'dash.h.checking'])
  const after = healthRows([], null, state([]), { step: 'idle' }, true)
  assert.deepEqual(after.slice(0, 4).map((r) => r.pill), ['dash.h.unavailable', 'dash.h.unavailable', 'dash.h.unavailable', 'dash.h.unavailable'])
  assert.equal(warningsIn(after), 0)
})

test('update row follows the update state', () => {
  const row = (u: UpdateState) => healthRows(TOOLS, CONN, state([]), u).at(-1)!
  assert.deepEqual([row(CURRENT).pill, row(CURRENT).tone], ['dash.h.uptodate', 'ok'])
  const info = { enabled: true, available: true, current: '0.5.0', latest: '0.6.0' }
  assert.deepEqual(row({ step: 'available', info }).value, { key: 'dash.h.available', params: { version: '0.6.0' } })
  assert.equal(row({ step: 'working', info, phase: 'downloading' }).pill, 'dash.h.updating')
  assert.equal(row({ step: 'error', message: 'x' }).tone, 'warn')
  assert.equal(row({ step: 'off', reason: 'x' }).pill, 'dash.h.updatesoff')
  assert.equal(row({ step: 'checking' }).pill, 'dash.h.checking')
})

test('time since a commit is given in seconds since 1970', () => {
  const now = Date.UTC(2026, 11, 12, 12, 0, 0)
  const at = (s: number) => Math.floor(now / 1000) - s
  assert.deepEqual(agoAt(at(5), now), { key: 'now', n: 0 })
  assert.deepEqual(agoAt(at(180), now), { key: 'minutes', n: 3 })
  assert.deepEqual(agoAt(at(7300), now), { key: 'hours', n: 2 })
  assert.deepEqual(agoAt(at(3 * 86400 + 5), now), { key: 'days', n: 3 })
  assert.equal(agoAt(at(90 * 86400), now).key, 'date')
})

test('the do word in an address is read only when it is one of ours', () => {
  assert.equal(doFromHash('#/projects?do=clone'), 'clone')
  assert.equal(doFromHash('#/projects?do=scan'), 'scan')
  assert.equal(doFromHash('#/accounts?do=add'), 'add')
  assert.equal(doFromHash('#/projects?do=format-disk'), '')
  assert.equal(doFromHash('#/projects'), '')
  assert.equal(doFromHash('#/workspace?p=x&do=clone'), 'clone')
})
