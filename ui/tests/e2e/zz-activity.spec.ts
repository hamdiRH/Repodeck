import { test, expect, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// The Activity drawer. Part 1: answers come from the test (port 4180). Part 2: a real repository (port 4181).
const TOKEN = 'e2e-token-0123456789'
const MOCK = 'http://127.0.0.1:4180'
const H1 = '1'.repeat(40)
const now = new Date().toISOString()
const STATE = {
  message: '',
  profiles: [{ id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '' }],
  default: 'a1',
  repos: [{ path: 'C:\\code\\api', name: 'api', github: 'bob/api', ssh: false, account: '', warnings: [], missing: false }],
}
type E = { id: number; command: string; started: string; ms: number; status: string; bytes: number }
const entry = (id: number, command: string, status: string, ms: number, bytes: number): E => ({ id, command, started: now, ms, status, bytes })

async function open(page: Page, init: { list: E[]; outputs?: Record<number, string[]>; fail?: boolean }) {
  const st = { list: init.list, calls: [] as Record<string, any>[], runs: 0, outputCalls: {} as Record<number, number> }
  await page.route('**/api/state', (r) => r.fulfill({ json: STATE }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  await page.route('**/api/git-view', (r) => r.fulfill({ json: { view: {
    branch: 'main', upstream: '', head: H1, ahead: 0, behind: 0, operation: '', width: 1, more: false,
    refs: [{ full: 'refs/heads/main', name: 'main', kind: 'local', current: true, track: '', hash: H1 }],
    stashes: [], undo: null, changes: [], commits: [{ hash: H1, parents: [], author: 'Ann', email: 'a@x', date: now, refs: [], subject: 'First', col: 0, lines: [] }],
  } } }))
  await page.route('**/api/git-run', (r) => { st.runs++; return r.fulfill({ json: { text: '', offset: 0, running: false } }) })
  await page.route('**/api/git-output', (r) => r.fulfill({ json: { text: '', offset: 0, running: false } }))
  await page.route('**/api/git-query', (r) => {
    const g = r.request().postDataJSON().git
    if (typeof g.op !== 'string' || !g.op.startsWith('activity')) return r.fulfill({ json: { pulls: [], note: '' } })
    st.calls.push(g)
    if (init.fail) return r.fulfill({ status: 500, json: { error: 'engine says no' } })
    if (g.op === 'activity') return r.fulfill({ json: { activity: st.list } })
    if (g.op === 'activity-output') {
      const seq = init.outputs?.[g.entry] ?? ['']
      const n = st.outputCalls[g.entry] ?? 0
      st.outputCalls[g.entry] = n + 1
      return r.fulfill({ json: { output: seq[Math.min(n, seq.length - 1)] } })
    }
    if (g.op === 'activity-stop') { st.list = st.list.map((e) => (e.id === g.entry ? { ...e, status: 'stopped' } : e)); return r.fulfill({ json: {} }) }
    if (g.op === 'activity-clear') { st.list = st.list.filter((e) => e.status === 'running'); return r.fulfill({ json: {} }) }
    if (g.op === 'activity-log') return r.fulfill({ json: { text: '$ git whole log\n' } })
    return r.fulfill({ json: {} })
  })
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/workspace?p=${encodeURIComponent('C:\\code\\api')}`)
  await expect(page.getByTestId('ws-commits')).toBeVisible()
  return st
}
const rows = (page: Page) => page.getByTestId('activity-row')
const LIST = [entry(1, 'git branch topic', 'ok', 12, 0), entry(2, 'git checkout nope', 'failed', 1500, 4), entry(3, 'git fetch --prune origin', 'running', 800, 6)]

test('nothing is asked before the drawer is opened, and it shows an empty hint', async ({ page }) => {
  const st = await open(page, { list: [] })
  await page.waitForTimeout(1200)
  expect(st.calls).toHaveLength(0)
  await page.getByTestId('activity-btn').click()
  await expect(page.getByTestId('activity')).toBeVisible()
  await expect(page.getByTestId('activity-empty')).toBeVisible()
  await expect(page.getByTestId('activity-btn')).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('activity-close').click()
  await expect(page.getByTestId('activity')).toHaveCount(0)
})

test('lists the newest command first with status, time and length', async ({ page }) => {
  await open(page, { list: LIST })
  await page.getByTestId('activity-btn').click()
  await expect(rows(page)).toHaveCount(3)
  await expect(rows(page).nth(0)).toHaveAttribute('data-status', 'running')
  await expect(rows(page).nth(0).getByTestId('activity-status')).toHaveText('Running')
  await expect(rows(page).nth(1).getByTestId('activity-status')).toHaveText('Failed')
  await expect(rows(page).nth(2).getByTestId('activity-status')).toHaveText('Done')
  await expect(rows(page).nth(1).getByTestId('activity-duration')).toHaveText('1.5 s')
  await expect(rows(page).nth(2).getByTestId('activity-duration')).toHaveText('12 ms')
  await expect(page.getByTestId('activity-count')).toHaveText('3 commands, 1 running, 1 failed')
  const red = await rows(page).nth(1).getByTestId('activity-status').evaluate((el) => getComputedStyle(el).color)
  const green = await rows(page).nth(2).getByTestId('activity-status').evaluate((el) => getComputedStyle(el).color)
  expect(red).not.toBe(green)
})

test('a row opens to show the output, and a running one keeps updating', async ({ page }) => {
  await open(page, { list: LIST, outputs: { 2: ['fatal: no such branch'], 3: ['From github.com', 'From github.com\n * [new branch] x'] } })
  await page.getByTestId('activity-btn').click()
  await rows(page).nth(1).getByTestId('activity-toggle').click()
  await expect(rows(page).nth(1).getByTestId('activity-output')).toHaveText('fatal: no such branch')
  await rows(page).nth(0).getByTestId('activity-toggle').click()
  await expect(rows(page).nth(0).getByTestId('activity-output')).toContainText('[new branch] x', { timeout: 5000 })
  await rows(page).nth(1).getByTestId('activity-toggle').click()
  await expect(rows(page).nth(1).getByTestId('activity-output')).toHaveCount(0)
})

test('a command with no output says so', async ({ page }) => {
  await open(page, { list: [entry(1, 'git branch topic', 'ok', 5, 0)], outputs: { 1: [''] } })
  await page.getByTestId('activity-btn').click()
  await rows(page).nth(0).getByTestId('activity-toggle').click()
  await expect(page.getByTestId('activity-output')).toHaveText('This command printed nothing.')
})

test('only a running command has Cancel, and it asks the engine to stop that one', async ({ page }) => {
  const st = await open(page, { list: LIST })
  await page.getByTestId('activity-btn').click()
  await expect(page.getByTestId('activity-stop')).toHaveCount(1)
  await page.getByTestId('activity-stop').click()
  await expect(rows(page).nth(0)).toHaveAttribute('data-status', 'stopped')
  await expect(page.getByTestId('activity-stop')).toHaveCount(0)
  expect(st.calls.find((c) => c.op === 'activity-stop')).toMatchObject({ entry: 3 })
})

test('Copy puts one command with its output on the clipboard, Copy log asks the engine for all of it', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await open(page, { list: LIST, outputs: { 2: ['boom'] } })
  await page.getByTestId('activity-btn').click()
  await rows(page).nth(1).getByTestId('activity-toggle').click()
  await expect(page.getByTestId('activity-output')).toHaveText('boom')
  await page.getByTestId('activity-copy').click()
  await expect(page.getByTestId('activity-note')).toHaveText('Copied.')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('$ git checkout nope  [failed, 1.5 s]\nboom\n')
  await page.getByTestId('activity-copy-all').click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('$ git whole log\n')
})

test('Open in Console fills the command box and does not run it', async ({ page }) => {
  const st = await open(page, { list: LIST, outputs: { 2: ['x'] } })
  await page.getByTestId('activity-btn').click()
  await rows(page).nth(1).getByTestId('activity-toggle').click()
  await page.getByTestId('activity-console').click()
  await expect(page.getByTestId('console')).toBeVisible()
  await expect(page.getByTestId('console-input')).toHaveValue('git checkout nope')
  expect(st.runs).toBe(0)
  // Activity and Console are two tabs of one drawer: go back to Activity, send another one, the text is replaced
  await expect(page.getByTestId('activity')).toHaveCount(0)
  await page.getByTestId('drawer-tab-activity').click()
  await rows(page).nth(2).getByTestId('activity-toggle').click()
  await rows(page).nth(2).getByTestId('activity-console').click()
  await expect(page.getByTestId('console-input')).toHaveValue('git branch topic')
  // closing the console forgets it
  await page.getByTestId('console-close').click()
  await page.getByTestId('console-btn').click()
  await expect(page.getByTestId('console-input')).toHaveValue('')
})

test('Clear empties the list but keeps what still runs', async ({ page }) => {
  await open(page, { list: LIST })
  await page.getByTestId('activity-btn').click()
  await page.getByTestId('activity-clear').click()
  await expect(rows(page)).toHaveCount(1)
  await expect(rows(page).nth(0)).toHaveAttribute('data-status', 'running')
})

test('an engine error is shown and the drawer stays usable', async ({ page }) => {
  await open(page, { list: [], fail: true })
  await page.getByTestId('activity-btn').click()
  await expect(page.getByTestId('activity-error')).toContainText('engine says no')
  await expect(page.getByTestId('activity-close')).toBeEnabled()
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
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'rd-act-')))
    dir = join(root, 'actdemo')
    mkdirSync(dir)
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'remote', 'add', 'origin', 'https://github.com/example/actdemo')
    git(dir, 'config', 'user.name', 'Cora Committer')
    git(dir, 'config', 'user.email', 'cora@example.com')
    writeFileSync(join(dir, 'a.txt'), 'one\n')
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'First')
    await call('scan', { folders: [root], depth: 2 })
  })
  test.afterAll(async () => { await call('remove-project', { path: dir }) })

  test('commands the app ran show up, a failure is red with its message, and Open in Console fills the box', async ({ page }) => {
    const head = git(dir, 'rev-parse', 'HEAD')
    expect((await call('git-branch', { path: dir, git: { op: 'create', name: 'topic', ref: '', branch: 'main', operation: '' } })).ok).toBe(true)
    expect((await call('git-do', { path: dir, git: { op: 'tag', hash: head, name: 'v1', branch: 'topic', operation: '' } })).ok).toBe(true)
    await call('git-do', { path: dir, git: { op: 'tag', hash: head, name: 'v1', branch: 'topic', operation: '' } }) // the same tag again: Git refuses
    await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/workspace?p=${encodeURIComponent(dir)}`)
    await expect(page.getByTestId('ws-commits')).toBeVisible()
    await page.getByTestId('activity-btn').click()
    const failed = page.locator('[data-testid="activity-row"][data-status="failed"]').first()
    await expect(failed).toBeVisible()
    await failed.getByTestId('activity-toggle').click()
    await expect(failed.getByTestId('activity-output')).toContainText('v1')
    const ok = page.locator('[data-testid="activity-row"][data-status="ok"]').filter({ hasText: 'topic' }).first()
    await expect(ok).toBeVisible()
    await failed.getByTestId('activity-console').click()
    await expect(page.getByTestId('console-input')).toHaveValue(/^git tag .*v1/)
    await page.getByTestId('drawer-tab-activity').click()
    await page.getByTestId('activity-copy-all').click()
    await page.getByTestId('activity-clear').click()
    await expect(rows(page)).toHaveCount(0)
  })
})
