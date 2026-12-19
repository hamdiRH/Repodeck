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
  await expect(first.getByTestId('ws-chip').locator('.label-name')).toHaveText(['main'])
  await expect(page.getByTestId('ws-commit').nth(1)).toContainText('2 days ago')
  await expect(page.getByTestId('ws-commit').nth(1).getByTestId('ws-chip').locator('.label-name')).toHaveText('v1.0')
  await expect(page.getByTestId('ws-commit').nth(1)).not.toContainText('bbbbbbb') // no SHA column any more: the hash is in the detail panel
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
  await row('gone').getByTestId('project-select').click()
  await expect(page.getByTestId('project-workspace')).toHaveCount(0)
  await row('api').getByTestId('project-select').click()
  await page.getByTestId('project-workspace').click()
  await expect(page.getByTestId('ws-name')).toHaveText('api')
  await expect(page.locator('[data-testid="main"]')).toBeVisible()
})

test('selecting a commit shows its message and files; a file shows its colored diff; Back returns to the modifications', async ({ page }) => {
  await openMock(page)
  const infos: Record<string, unknown>[] = []
  await page.route('**/api/git-info', async (r) => {
    infos.push(r.request().postDataJSON())
    await r.fulfill({ json: { info: { hash: 'a'.repeat(40), author: 'bob <b@x.dev>', date: '2026-12-01T10:00:00+01:00', message: "Merge branch 'c1'\n\nBody line", files: [{ path: 'src/server.go', code: 'M' }, { path: 'docs/new.md', code: 'A' }] } } })
  })
  const diffs: Record<string, unknown>[] = []
  await page.route('**/api/git-diff', async (r) => {
    diffs.push(r.request().postDataJSON())
    await r.fulfill({ json: { diff: 'diff --git a/src/server.go b/src/server.go\n--- a/src/server.go\n+++ b/src/server.go\n@@ -1,2 +1,2 @@\n-port := 8080\n+port := 9090\n same\n' } })
  })
  await expect(page.getByTestId('ws-changes-panel')).toBeVisible()
  await page.getByTestId('ws-commit').first().getByRole('button').click()
  await expect(page.getByTestId('ws-commit-panel')).toBeVisible()
  expect(infos[0]).toMatchObject({ path: 'C:\\code\\api', git: { hash: 'a'.repeat(40) } })
  await expect(page.getByTestId('ws-message')).toHaveText("Merge branch 'c1'") // the title; the rest of the message is the body
  await expect(page.getByTestId('ws-body')).toHaveText('Body line')
  await expect(page.getByTestId('person-author')).toContainText('bob') // an older answer without people still names the author
  await expect(page.getByTestId('ws-change')).toHaveCount(2)
  await page.getByTestId('ws-change').first().locator('.ws-file').click()
  await expect(page.getByTestId('ws-diff')).toContainText('port := 9090')
  expect(diffs[0]).toMatchObject({ git: { hash: 'a'.repeat(40), file: 'src/server.go' } })
  await expect(page.locator('.dl.add')).toHaveCount(1)
  await expect(page.locator('.dl.del')).toHaveCount(1)
  await expect(page.locator('.dl.hunk')).toHaveCount(1)
  await page.getByTestId('ws-back').click()
  await expect(page.getByTestId('ws-changes-panel')).toBeVisible()
  await expect(page.getByTestId('ws-diff')).toHaveCount(0)
  // a working-folder file asks for its diff without a commit
  await page.getByTestId('ws-change').first().locator('.ws-file').click()
  await expect(page.getByTestId('ws-diff')).toBeVisible()
  expect(diffs[1]).toMatchObject({ git: { file: 'src/server.go' } })
  expect((diffs[1] as { git: Record<string, unknown> }).git.hash).toBeUndefined()
})

test('a failing commit or diff read shows a message', async ({ page }) => {
  await openMock(page)
  await page.route('**/api/git-info', (r) => r.fulfill({ status: 400, json: { error: 'unknown commit' } }))
  await page.getByTestId('ws-commit').first().getByRole('button').click()
  await expect(page.getByTestId('ws-info-error')).toContainText('unknown commit')
})

test('arrow keys move the selection through the history', async ({ page }) => {
  await openMock(page)
  await page.route('**/api/git-info', (r) => r.fulfill({ json: { info: { hash: 'x'.repeat(40), author: 'a', date: '', message: 'm', files: [] } } }))
  await page.getByTestId('ws-scroll').focus()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByTestId('ws-commit').first()).toHaveClass(/on/)
  await page.keyboard.press('ArrowDown')
  await expect(page.getByTestId('ws-commit').nth(1)).toHaveClass(/on/)
  await page.keyboard.press('ArrowDown') // stays on the last one
  await expect(page.getByTestId('ws-commit').nth(1)).toHaveClass(/on/)
  await page.keyboard.press('ArrowUp')
  await expect(page.getByTestId('ws-commit').first()).toHaveClass(/on/)
})

test('Load more asks the engine for a bigger page', async ({ page }) => {
  const asked = await openMock(page)
  await page.getByTestId('ws-more').click()
  await expect.poll(() => asked.length).toBeGreaterThan(1)
  expect((asked[asked.length - 1] as { git: { limit: number } }).git.limit).toBe(800)
})

test('ten thousand commits: only the visible rows exist, and scrolling reaches the end', async ({ page }) => {
  const N = 10000
  const commits = Array.from({ length: N }, (_, i) => ({
    hash: i.toString(16).padStart(40, '0'), parents: i + 1 < N ? [(i + 1).toString(16).padStart(40, '0')] : [], author: 'bob', email: 'b@x.dev',
    date: hoursAgo(i / 10), refs: i === 0 ? ['HEAD -> refs/heads/main'] : [], subject: `Commit number ${i}`, col: i % 3,
    lines: [[i % 3, i % 3, 0, i % 3], [i % 3, i % 3, 1, i % 3]],
  }))
  await openMock(page, { view: { ...VIEW.view, commits, more: false, width: 3 } })
  expect(await page.getByTestId('ws-commit').count()).toBeLessThan(60)
  await expect(page.getByTestId('ws-commits')).toContainText('Commit number 0')
  await page.getByTestId('ws-scroll').evaluate((el) => { el.scrollTop = el.scrollHeight })
  await expect(page.getByTestId('ws-commits')).toContainText(`Commit number ${N - 1}`)
  expect(await page.getByTestId('ws-commit').count()).toBeLessThan(60)
  await page.getByTestId('ws-scroll').evaluate((el) => { el.scrollTop = 44 * 5000 })
  await expect(page.getByTestId('ws-commits')).toContainText('Commit number 5000')
  // each row draws lines and a dot
  await expect(page.getByTestId('ws-commit').first().locator('svg path')).toHaveCount(2)
  await expect(page.getByTestId('ws-commit').first().getByTestId('graph-node')).toHaveCount(1)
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

  test('a real commit shows its files and diff; a branch makes the graph use a second lane', async ({ page }) => {
    await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/workspace?p=${encodeURIComponent(dir)}`)
    const second = page.locator('[data-testid="ws-commit"]', { hasText: 'Second commit on feature' })
    await expect(second).toBeVisible()
    await second.getByRole('button').click()
    await expect(page.getByTestId('ws-commit-panel')).toBeVisible()
    await expect(page.getByTestId('ws-message')).toHaveText('Second commit on feature')
    await expect(page.getByTestId('ws-change')).toHaveCount(1)
    await page.getByTestId('ws-change').locator('.ws-file').click()
    await expect(page.getByTestId('ws-diff')).toContainText('+two')
    await page.getByTestId('ws-back').click()
    await page.getByTestId('ws-change').filter({ hasText: 'a.txt' }).locator('.ws-file').click()
    await expect(page.getByTestId('ws-diff')).toContainText('+one changed')
    await page.getByTestId('diff-close').click() // the diff takes the place of the history until it is closed
    expect(await page.locator('[data-testid="ws-commit"] svg path').count()).toBeGreaterThan(1)
    await expect(page.locator('[data-testid="ws-commit"] [data-testid="graph-node"]')).toHaveCount(2)
  })
})
