import { test, expect, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// File name starts with "zz": part 2 scans a folder on the shared engine (port 4181), which changes its folder list.
const TOKEN = 'e2e-token-0123456789'

// ---------- Part 1: the screen, with answers given by the test ----------
const MOCK = 'http://127.0.0.1:4180'
const P = (name: string, extra: Record<string, unknown> = {}) => ({ path: `C:\\code\\${name}`, name, github: `bob/${name}`, ssh: false, account: '', warnings: [], missing: false, ...extra })
const STATE = {
  message: '',
  profiles: [{ id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '' }],
  default: 'a1',
  repos: [P('api'), P('gone', { missing: true })],
}
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600e3).toISOString()
const VIEW = {
  view: {
    branch: 'main', upstream: 'origin/main', head: 'a'.repeat(40), ahead: 5, behind: 1, operation: '', width: 2, more: true,
    refs: [
      { full: 'refs/heads/main', name: 'main', kind: 'local', current: true, track: 'ahead 5, behind 1', hash: 'a' },
      { full: 'refs/heads/docs', name: 'docs', kind: 'local', current: false, track: '', hash: 'b' },
      { full: 'refs/remotes/origin/main', name: 'origin/main', kind: 'remote', current: false, track: '', hash: 'a' },
      { full: 'refs/remotes/origin/HEAD', name: 'origin/HEAD', kind: 'remote', current: false, track: '', hash: 'a' },
      { full: 'refs/tags/v1.0', name: 'v1.0', kind: 'tag', current: false, track: '', hash: 'c' },
    ],
    stashes: [{ hash: 's'.repeat(40), ref: 'stash@{0}', message: 'WIP on main' }],
    changes: [{ path: 'src/server.go', code: 'M', orig: '' }, { path: 'new.txt', code: '?', orig: '' }, { path: 'b.go', code: 'R', orig: 'a.go' }],
    commits: [
      { hash: 'a'.repeat(40), parents: ['b'.repeat(40)], author: 'bob', email: 'b@x.dev', date: hoursAgo(0.001), refs: ['HEAD -> refs/heads/main', 'refs/remotes/origin/main'], subject: "Merge branch 'c1'", col: 0, lines: [] },
      { hash: 'b'.repeat(40), parents: [], author: 'colleague', email: 'c@x.dev', date: hoursAgo(50), refs: ['tag: refs/tags/v1.0'], subject: 'Initial commit', col: 0, lines: [] },
    ],
  },
}

async function openMock(page: Page, view: unknown = VIEW, hash = `workspace?p=${encodeURIComponent('C:\\code\\api')}`) {
  await page.route('**/api/state', (r) => r.fulfill({ json: STATE }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  const asked: Record<string, unknown>[] = []
  await page.route('**/api/git-view', async (r) => {
    asked.push(r.request().postDataJSON())
    if (view && typeof view === 'object' && 'error' in view) await r.fulfill({ status: 400, json: view })
    else await r.fulfill({ json: view as object })
  })
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/${hash}`)
  return asked
}

test('the header, branches, history and changes come from the engine view', async ({ page }) => {
  const asked = await openMock(page)
  await expect(page.getByTestId('ws-name')).toHaveText('api')
  await expect(page.getByTestId('ws-path')).toHaveText('C:\\code\\api')
  await expect(page.getByTestId('ws-account')).toHaveText('Personal')
  await expect(page.getByTestId('ws-branch')).toHaveText('main')
  await expect(page.getByTestId('ws-ahead')).toHaveText('5 ahead')
  await expect(page.getByTestId('ws-behind')).toHaveText('1 behind')
  expect(asked[0]).toMatchObject({ path: 'C:\\code\\api' })
  // branches: current one marked, remote HEAD alias hidden, tags and stashes listed
  await expect(page.getByTestId('ws-ref')).toHaveCount(2)
  await expect(page.locator('[data-testid="ws-ref"][data-current="true"]')).toContainText('main')
  await expect(page.getByTestId('ws-remote')).toContainText('origin/main')
  await expect(page.getByTestId('ws-remote')).not.toContainText('origin/HEAD')
  await expect(page.getByTestId('ws-tags')).toContainText('v1.0')
  await expect(page.getByTestId('ws-stashes')).toContainText('stash@{0}: WIP on main')
  // history
  await expect(page.getByTestId('ws-commit')).toHaveCount(2)
  const first = page.getByTestId('ws-commit').first()
  await expect(first).toContainText("Merge branch 'c1'")
  await expect(first).toContainText('just now')
  await expect(first.getByTestId('ws-chip')).toHaveText(['main', 'origin/main'])
  await expect(page.getByTestId('ws-commit').nth(1)).toContainText('2 days ago')
  await expect(page.getByTestId('ws-commit').nth(1).getByTestId('ws-chip')).toHaveText('v1.0')
  await expect(page.getByTestId('ws-commit').nth(1)).toContainText('bbbbbbb')
  await expect(page.getByTestId('ws-more')).toBeVisible()
  // changes
  await expect(page.getByTestId('ws-changes').locator('li')).toHaveCount(3)
  await expect(page.locator('[data-testid="ws-change"][data-code="R"]')).toContainText('b.go')
})

test('Refresh reads again; a clean project and an empty history say so', async ({ page }) => {
  const asked = await openMock(page, { view: { branch: 'main', refs: [], stashes: [], changes: [], commits: [], width: 1 } })
  await expect(page.getByTestId('ws-clean')).toBeVisible()
  await expect(page.getByTestId('ws-nocommits')).toBeVisible()
  await expect(page.getByTestId('ws-ahead')).toHaveCount(0)
  await page.getByTestId('ws-refresh').click()
  await expect.poll(() => asked.length).toBe(2)
})

test('a merge in progress and a detached HEAD are shown in the header', async ({ page }) => {
  await openMock(page, { view: { ...VIEW.view, branch: '', operation: 'merge', ahead: 0, behind: 0 } })
  await expect(page.getByTestId('ws-branch')).toHaveText('detached')
  await expect(page.getByTestId('ws-operation')).toHaveText('merge in progress')
})

test('a Git problem and an engine error are shown as messages, not a blank page', async ({ page }) => {
  await openMock(page, { problem: { title: 'This folder is not a Git repository', help: 'Open another folder.', details: 'fatal: not a git repository', fixes: [] } })
  await expect(page.getByTestId('ws-problem')).toContainText('not a Git repository')
  await expect(page.getByTestId('ws-problem')).toContainText('fatal: not a git repository')
  const p2 = await page.context().newPage()
  await openMock(p2, { error: 'unknown project, scan again' })
  await expect(p2.getByTestId('ws-error')).toContainText('unknown project, scan again')
})

test('without a project, or with an unknown one, the page lists projects to open; a missing folder is not offered', async ({ page }) => {
  await openMock(page, VIEW, 'workspace')
  await expect(page.getByTestId('ws-picker')).toBeVisible()
  await expect(page.getByTestId('ws-pick-item')).toHaveCount(1) // "gone" is missing
  await expect(page.getByTestId('ws-pick-hint')).toContainText('Open a project')
  await page.getByTestId('ws-pick-item').getByRole('link').click()
  await expect(page.getByTestId('ws-name')).toHaveText('api')
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/workspace?p=${encodeURIComponent('C:\\nowhere')}`)
  await expect(page.getByTestId('ws-pick-hint')).toContainText('not in the list')
})

test('every project row opens its workspace (not a missing one)', async ({ page }) => {
  await openMock(page, VIEW, 'projects')
  const row = (n: string) => page.getByTestId('project-row').filter({ has: page.getByTestId('project-name').getByText(n, { exact: true }) })
  await expect(row('gone').getByTestId('project-workspace')).toHaveCount(0)
  await row('api').getByTestId('project-workspace').click()
  await expect(page.getByTestId('ws-name')).toHaveText('api')
  await expect(page.locator('[data-testid="main"]')).toBeVisible()
})

// ---------- Part 2: a real Git repository on the real engine (port 4181) ----------
const ENGINE = 'http://127.0.0.1:4181'
const call = async (action: string, body: Record<string, unknown> = {}) => {
  const res = await fetch(`${ENGINE}/api/${action}`, { method: 'POST', headers: { 'X-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const json = (await res.json()) as Record<string, any>
  if (!res.ok) throw new Error(`${action}: ${json.error}`)
  return json
}
const git = (cwd: string, ...args: string[]) => {
  const r = spawnSync('git', ['-c', 'user.name=Tester', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
}

test.describe('real engine', () => {
  test.describe.configure({ mode: 'serial' })
  let dir = ''
  test.beforeAll(async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'rd-ws-')))
    dir = join(root, 'wsdemo')
    mkdirSync(dir)
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'remote', 'add', 'origin', 'https://github.com/example/wsdemo')
    writeFileSync(join(dir, 'a.txt'), 'one\n')
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'First commit')
    git(dir, 'tag', 'v0.1')
    git(dir, 'checkout', '-q', '-b', 'feature/x')
    writeFileSync(join(dir, 'b.txt'), 'two\n')
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'Second commit on feature')
    git(dir, 'checkout', '-q', 'main')
    writeFileSync(join(dir, 'a.txt'), 'one changed\n')
    writeFileSync(join(dir, 'notes.txt'), 'untracked\n')
    await call('scan', { folders: [root], depth: 2 })
  })
  test.afterAll(async () => { await call('remove-project', { path: dir }).catch(() => undefined) })

  test('a real repository shows its branches, tag, history and changes', async ({ page }) => {
    await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/workspace?p=${encodeURIComponent(dir)}`)
    await expect(page.getByTestId('ws-name')).toHaveText('wsdemo')
    await expect(page.getByTestId('ws-branch')).toHaveText('main')
    await expect(page.getByTestId('ws-ref')).toHaveCount(2)
    await expect(page.getByTestId('ws-local')).toContainText('feature/x')
    await expect(page.getByTestId('ws-tags')).toContainText('v0.1')
    await expect(page.getByTestId('ws-commit')).toHaveCount(2)
    await expect(page.getByTestId('ws-commits')).toContainText('Second commit on feature')
    await expect(page.getByTestId('ws-commits')).toContainText('First commit')
    await expect(page.locator('[data-testid="ws-change"][data-code="M"]')).toContainText('a.txt')
    await expect(page.locator('[data-testid="ws-change"][data-code="?"]')).toContainText('notes.txt')
  })

  test('reading does not change the project; Refresh sees a new file', async ({ page }) => {
    const before = spawnSync('git', ['status', '--porcelain'], { cwd: dir, encoding: 'utf8' }).stdout
    await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/workspace?p=${encodeURIComponent(dir)}`)
    await expect(page.getByTestId('ws-change')).toHaveCount(2)
    expect(spawnSync('git', ['status', '--porcelain'], { cwd: dir, encoding: 'utf8' }).stdout).toBe(before)
    writeFileSync(join(dir, 'third.txt'), 'x\n')
    await page.getByTestId('ws-refresh').click()
    await expect(page.getByTestId('ws-change')).toHaveCount(3)
  })
})
