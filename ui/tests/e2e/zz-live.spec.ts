import { test, expect, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Live changes (patch 0048). Part 1: answers come from the test (port 4180). Part 2: a real repository (port 4181).
const TOKEN = 'e2e-token-0123456789'
const MOCK = 'http://127.0.0.1:4180'
const now = new Date().toISOString()
const h = (n: number) => String(n).padStart(2, '0').repeat(20)
const STATE = {
  message: '',
  profiles: [{ id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '' }],
  default: 'a1',
  repos: [{ path: 'C:\\code\\api', name: 'api', github: 'bob/api', ssh: false, account: '', warnings: [], missing: false }],
}

test('the screen reads the project again by itself when the fingerprint changes, and only then', async ({ page }) => {
  const st = { token: 't1', changes: 0, views: 0, pulses: 0, fail: false }
  await page.route('**/api/state', (r) => r.fulfill({ json: STATE }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  await page.route('**/api/git-view', (r) => {
    st.views++
    return r.fulfill({ json: { view: { branch: 'main', upstream: '', head: h(1), ahead: 0, behind: 0, operation: '', width: 1, more: false, refs: [], stashes: [], undo: null,
      changes: Array.from({ length: st.changes }, (_, i) => ({ path: `f${i}.ts`, code: 'M', staged: false })),
      commits: [{ hash: h(1), parents: [], author: 'Ann', email: 'a@x', date: now, refs: [], subject: st.changes > 0 ? 'Commit one' : 'Commit one', col: 0, lines: [] }] } } })
  })
  await page.route('**/api/git-query', (r) => {
    const g = r.request().postDataJSON().git
    if (g.op !== 'pulse') return r.fulfill({ json: { pulls: [], note: '' } })
    st.pulses++
    if (st.fail) return r.fulfill({ status: 500, json: { error: 'no' } })
    return r.fulfill({ json: { token: st.token, ms: 5 } })
  })
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/workspace?p=${encodeURIComponent('C:\\code\\api')}`)
  await expect(page.getByTestId('ws-commits')).toBeVisible()
  await expect(page.getByTestId('ws-wip')).toHaveCount(0)
  // nothing changes: the pulses come, the view is not read again
  await expect.poll(() => st.pulses, { timeout: 9000 }).toBeGreaterThanOrEqual(2)
  expect(st.views).toBe(1)
  // something changes outside: the next look sees another fingerprint and the screen follows, without a click
  st.changes = 2
  st.token = 't2'
  await expect(page.getByTestId('ws-wip')).toHaveCount(1, { timeout: 9000 })
  await expect(page.getByTestId('ws-wip-text')).toHaveText('2 changes not committed')
  expect(st.views).toBe(2)
  const after = st.pulses
  await expect.poll(() => st.pulses, { timeout: 9000 }).toBeGreaterThan(after)
  expect(st.views).toBe(2) // the same fingerprint again: no more reads
  // failures do not break the screen
  st.fail = true
  const failing = st.pulses
  await expect.poll(() => st.pulses, { timeout: 9000 }).toBeGreaterThan(failing)
  await expect(page.getByTestId('ws-wip')).toHaveCount(1)
  await expect(page.getByTestId('ws-error')).toHaveCount(0)
})

test('looking again waits while the window is hidden and happens at once when it is shown', async ({ page }) => {
  let pulses = 0
  await page.route('**/api/state', (r) => r.fulfill({ json: STATE }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  await page.route('**/api/git-view', (r) => r.fulfill({ json: { view: { branch: 'main', upstream: '', head: h(1), ahead: 0, behind: 0, operation: '', width: 1, more: false, refs: [], stashes: [], undo: null, changes: [],
    commits: [{ hash: h(1), parents: [], author: 'Ann', email: 'a@x', date: now, refs: [], subject: 'One', col: 0, lines: [] }] } } }))
  await page.route('**/api/git-query', (r) => { if (r.request().postDataJSON().git.op === 'pulse') pulses++; return r.fulfill({ json: { token: 'same', ms: 1 } }) })
  await page.addInitScript(() => {
    let state = 'visible'
    Object.defineProperty(document, 'visibilityState', { get: () => state, configurable: true })
    ;(window as unknown as { __hide: (v: boolean) => void }).__hide = (v) => { state = v ? 'hidden' : 'visible'; document.dispatchEvent(new Event('visibilitychange')) }
  })
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/workspace?p=${encodeURIComponent('C:\\code\\api')}`)
  await expect(page.getByTestId('ws-commits')).toBeVisible()
  await expect.poll(() => pulses).toBeGreaterThanOrEqual(2) // one before the first read, one from the timer
  await page.evaluate(() => (window as unknown as { __hide: (v: boolean) => void }).__hide(true))
  await page.waitForTimeout(500)
  const hidden = pulses
  await page.waitForTimeout(4500)
  expect(pulses).toBe(hidden) // nothing while hidden
  await page.evaluate(() => (window as unknown as { __hide: (v: boolean) => void }).__hide(false))
  await expect.poll(() => pulses, { timeout: 1500 }).toBeGreaterThan(hidden) // at once, not after the delay
})

// ---------- Part 2: a real repository on the real engine ----------
const ENGINE = 'http://127.0.0.1:4181'
const call = async (action: string, body: Record<string, unknown> = {}) => {
  const res = await fetch(`${ENGINE}/api/${action}`, { method: 'POST', headers: { 'X-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return { ok: res.ok, json: (await res.json()) as Record<string, any> }
}
const git = (cwd: string, ...args: string[]) => {
  const r = spawnSync('git', ['-c', 'user.name=Cora Committer', '-c', 'user.email=cora@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout.trim()
}

test.describe('real engine', () => {
  test.describe.configure({ mode: 'serial' })
  let dir = ''
  test.beforeAll(async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'rd-live-')))
    dir = join(root, 'livedemo')
    mkdirSync(dir)
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'remote', 'add', 'origin', 'https://github.com/example/livedemo')
    git(dir, 'config', 'user.name', 'Cora Committer')
    git(dir, 'config', 'user.email', 'cora@example.com')
    writeFileSync(join(dir, 'a.txt'), 'one\n')
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'First')
    await call('scan', { folders: [root], depth: 2 })
  })
  test.afterAll(async () => { await call('remove-project', { path: dir }) })

  test('a file, a commit and a branch made in a terminal show up without clicking Refresh', async ({ page }) => {
    await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/workspace?p=${encodeURIComponent(dir)}`)
    await expect(page.getByTestId('ws-commits')).toBeVisible()
    await expect(page.getByTestId('ws-wip')).toHaveCount(0)
    writeFileSync(join(dir, 'a.txt'), 'two\n') // an edit outside
    await expect(page.getByTestId('ws-wip-text')).toHaveText('1 change not committed', { timeout: 12000 })
    writeFileSync(join(dir, 'a.txt'), 'three\n') // the same file edited again: still one change, but the screen notices
    writeFileSync(join(dir, 'b.txt'), 'new\n')
    await expect(page.getByTestId('ws-wip-text')).toHaveText('2 changes not committed', { timeout: 12000 })
    git(dir, 'add', '-A')
    git(dir, 'commit', '-q', '-m', 'Made in a terminal')
    await expect(page.getByTestId('ws-commit')).toHaveCount(2, { timeout: 12000 })
    await expect(page.getByTestId('ws-wip')).toHaveCount(0)
    git(dir, 'branch', 'from-terminal')
    await expect(page.getByTestId('ws-local')).toContainText('from-terminal', { timeout: 12000 })
    // the look itself is not in the Activity log
    const list = (await call('git-query', { path: dir, git: { op: 'activity' } })).json.activity as { command: string }[]
    expect(list.some((e) => /status|for-each-ref|rev-parse/.test(e.command))).toBe(false)
  })
})
