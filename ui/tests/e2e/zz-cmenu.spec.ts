import { test, expect, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// The right-click menu on a commit. Part 1: answers come from the test (port 4180). Part 2: a real repository (port 4181).
const TOKEN = 'e2e-token-0123456789'
const MOCK = 'http://127.0.0.1:4180'
const STATE = {
  message: '',
  profiles: [{ id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '' }],
  default: 'a1',
  repos: [{ path: 'C:\\code\\api', name: 'api', github: 'bob/api', ssh: false, account: '', warnings: [], missing: false }],
}
const H1 = '1'.repeat(40)
const H2 = '2'.repeat(40)
const H3 = '3'.repeat(40)
const now = new Date().toISOString()
const commit = (hash: string, parents: string[], subject: string) => ({ hash, parents, author: 'Ann Author', email: 'ann@example.com', date: now, refs: [], subject, col: 0, lines: [] })
type Sent = { action: string; git: Record<string, any> }

async function open(page: Page, over: { operation?: string; branch?: string; github?: string; fail?: boolean } = {}) {
  const sent: Sent[] = []
  const opened: Record<string, any>[] = []
  const state = { ...STATE, repos: [{ ...STATE.repos[0]!, github: over.github ?? 'bob/api' }] }
  await page.route('**/api/state', (r) => r.fulfill({ json: state }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  await page.route('**/api/git-view', (r) => r.fulfill({ json: { view: {
    branch: over.branch ?? 'main', upstream: '', head: H1, ahead: 0, behind: 0, operation: over.operation ?? '', width: 1, more: false,
    refs: [{ full: 'refs/heads/main', name: 'main', kind: 'local', current: true, track: '', hash: H1 }, { full: 'refs/tags/v1', name: 'v1', kind: 'tag', current: false, track: '', hash: H3 }],
    stashes: [], undo: null, changes: [],
    commits: [commit(H1, [H2], 'Newest commit'), commit(H2, [H3], 'Middle commit'), commit(H3, [], 'First commit')],
  } } }))
  await page.route('**/api/git-info', (r) => r.fulfill({ json: { info: { hash: r.request().postDataJSON().git.hash, author: 'Ann <a@x>', date: now, committedDate: now, parents: [], authorPerson: { name: 'Ann', email: 'a@x' }, committer: { name: 'Ann', email: 'a@x' }, coAuthors: [], message: 'm', files: [] } } }))
  await page.route('**/api/git-query', (r) => r.fulfill({ json: { pulls: [], note: '' } }))
  const write = (name: string) => page.route(`**/api/${name}`, (r) => {
    const b = r.request().postDataJSON()
    sent.push({ action: name, git: b.git })
    return r.fulfill({ json: over.fail ? { problem: { title: 'Git said no', help: 'Try again later.', details: '', fixes: [] } } : { message: 'Done.' } })
  })
  await write('git-do')
  await write('git-branch')
  await page.route('**/api/open', (r) => { opened.push(r.request().postDataJSON()); return r.fulfill({ json: {} }) })
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/workspace?p=${encodeURIComponent('C:\\code\\api')}`)
  await expect(page.getByTestId('ws-commits')).toBeVisible()
  return { sent, opened }
}
const row = (page: Page, h: string) => page.locator(`[data-testid="ws-commit"][data-hash="${h}"] .ws-commit-btn`)
const menu = async (page: Page, h: string) => { await row(page, h).click({ button: 'right' }); await expect(page.getByTestId('commit-menu')).toBeVisible() }

test('right-click opens the menu next to the row and selects the commit', async ({ page }) => {
  await open(page)
  await menu(page, H2)
  await expect(row(page, H2)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('ws-message')).toHaveText('m')
  await expect(page.getByRole('menuitem')).toHaveCount(10)
  const box = await page.getByTestId('commit-menu').boundingBox()
  expect(box!.x).toBeGreaterThanOrEqual(0)
  expect(box!.y + box!.height).toBeLessThanOrEqual(800)
})

test('the commit you are on has blocked choices with a reason, and a blocked click does nothing', async ({ page }) => {
  const { sent } = await open(page)
  await menu(page, H1)
  for (const id of ['checkout', 'cherry-pick', 'reset-keep', 'reset-soft']) {
    await expect(page.getByTestId(`cm-${id}`)).toHaveAttribute('aria-disabled', 'true')
    await expect(page.getByTestId(`cm-${id}`)).toHaveAttribute('title', 'You are already on this commit.')
  }
  await expect(page.getByTestId('cm-revert')).not.toHaveAttribute('aria-disabled', 'true')
  await page.getByTestId('cm-checkout').click({ force: true })
  await expect(page.getByTestId('confirm-dialog')).toHaveCount(0)
  expect(sent).toHaveLength(0)
})

test('while an operation runs, every Git choice is blocked but copy still works', async ({ page }) => {
  await open(page, { operation: 'bisect' })
  await menu(page, H2)
  await expect(page.getByTestId('cm-tag')).toHaveAttribute('title', 'Finish or stop the running Git operation first.')
  await expect(page.getByTestId('cm-create-branch')).toHaveAttribute('aria-disabled', 'true')
  await expect(page.getByTestId('cm-copy-hash')).not.toHaveAttribute('aria-disabled', 'true')
})

test('a detached HEAD blocks reset, revert and pick, with the reason', async ({ page }) => {
  await open(page, { branch: '' })
  await menu(page, H2)
  await expect(page.getByTestId('cm-revert')).toHaveAttribute('title', 'You are not on a branch. Switch to a branch first.')
  await expect(page.getByTestId('cm-tag')).not.toHaveAttribute('aria-disabled', 'true')
})

test('a project without a GitHub address cannot open the commit page', async ({ page }) => {
  await open(page, { github: '' })
  await menu(page, H2)
  await expect(page.getByTestId('cm-open-github')).toHaveAttribute('aria-disabled', 'true')
})

test('Escape closes the menu and returns focus to the row', async ({ page }) => {
  await open(page)
  await row(page, H2).focus()
  await page.keyboard.press('Shift+F10')
  await expect(page.getByTestId('commit-menu')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('commit-menu')).toHaveCount(0)
  await expect(row(page, H2)).toBeFocused()
})

test('arrow keys skip blocked choices and Enter runs the focused one', async ({ page }) => {
  const { sent } = await open(page)
  await menu(page, H1)
  await expect(page.getByTestId('cm-create-branch')).toBeFocused()
  await page.keyboard.press('ArrowDown') // checkout, cherry-pick are blocked, so revert
  await expect(page.getByTestId('cm-revert')).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(page.getByTestId('cm-create-branch')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('confirm-dialog')).toBeVisible()
  expect(sent).toHaveLength(0)
})

test('clicking outside closes the menu', async ({ page }) => {
  await open(page)
  await menu(page, H2)
  await page.getByTestId('ws-name').click()
  await expect(page.getByTestId('commit-menu')).toHaveCount(0)
})

test('create branch asks for a name, checks it, and sends the commit as the start', async ({ page }) => {
  const { sent } = await open(page)
  await menu(page, H2)
  await page.getByTestId('cm-create-branch').click()
  await expect(page.getByTestId('name-dialog')).toBeVisible()
  await expect(page.getByTestId('name-go')).toBeDisabled()
  await page.getByTestId('name-input').fill('bad name')
  await expect(page.getByTestId('name-why')).toContainText('spaces')
  await page.getByTestId('name-input').fill('main')
  await expect(page.getByTestId('name-why')).toContainText('already exists')
  await page.getByTestId('name-input').fill('feature/old')
  await page.getByTestId('name-go').click()
  await expect(page.getByTestId('name-dialog')).toHaveCount(0)
  expect(sent).toEqual([{ action: 'git-branch', git: { op: 'create', ref: H2, name: 'feature/old', branch: 'main', operation: '' } }])
  await expect(page.getByTestId('notice')).toContainText('Done.')
})

test('create tag rejects a name that is already a tag and sends the commit', async ({ page }) => {
  const { sent } = await open(page)
  await menu(page, H2)
  await page.getByTestId('cm-tag').click()
  await page.getByTestId('name-input').fill('v1')
  await expect(page.getByTestId('name-why')).toContainText('tag with this name')
  await page.getByTestId('name-input').fill('v2')
  await page.getByTestId('name-input').press('Enter')
  await expect(page.getByTestId('name-dialog')).toHaveCount(0)
  expect(sent[0]).toEqual({ action: 'git-do', git: { op: 'tag', hash: H2, name: 'v2', branch: 'main', operation: '' } })
})

test('a failed create keeps the dialog open and shows the reason', async ({ page }) => {
  await open(page, { fail: true })
  await menu(page, H2)
  await page.getByTestId('cm-create-branch').click()
  await page.getByTestId('name-input').fill('x')
  await page.getByTestId('name-go').click()
  await expect(page.getByTestId('name-fail')).toContainText('Git said no')
  await expect(page.getByTestId('name-dialog')).toBeVisible()
})

for (const [id, op, extra, extraAction] of [
  ['checkout', 'checkout', { ref: H2 }, 'git-branch'],
  ['cherry-pick', 'cherry-pick', { hash: H2 }, 'git-do'],
  ['revert', 'revert', { hash: H2 }, 'git-do'],
  ['reset-keep', 'reset', { hash: H2, mode: 'keep' }, 'git-do'],
  ['reset-soft', 'reset', { hash: H2, mode: 'soft' }, 'git-do'],
] as const) {
  test(`${id} asks first, Cancel changes nothing, OK sends the right request`, async ({ page }) => {
    const { sent } = await open(page)
    // H3 is an older commit of the branch; H2 is used for every action except where blocked
    await menu(page, H2)
    await page.getByTestId(`cm-${id}`).click()
    await expect(page.getByTestId('confirm-dialog')).toBeVisible()
    await expect(page.getByTestId('confirm-cancel')).toBeFocused()
    await page.getByTestId('confirm-cancel').click()
    expect(sent).toHaveLength(0)
    await menu(page, H2)
    await page.getByTestId(`cm-${id}`).click()
    await page.getByTestId('confirm-ok').click()
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0)
    expect(sent).toEqual([{ action: extraAction, git: { op, ...extra, branch: 'main', operation: '' } }])
    await expect(page.getByTestId('notice')).toContainText('Done.')
  })
}

test('a failed reset shows the reason inside the question', async ({ page }) => {
  await open(page, { fail: true })
  await menu(page, H2)
  await page.getByTestId('cm-reset-keep').click()
  await page.getByTestId('confirm-ok').click()
  await expect(page.getByTestId('confirm-error')).toContainText('Git said no')
})

test('copy hash and copy message use the clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await open(page)
  await menu(page, H2)
  await page.getByTestId('cm-copy-hash').click()
  await expect(page.getByTestId('notice')).toContainText('hash copied')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(H2)
  await menu(page, H2)
  await page.getByTestId('cm-copy-message').click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Middle commit')
})

test('open on GitHub asks the engine for the commit page', async ({ page }) => {
  const { opened } = await open(page)
  await menu(page, H2)
  await page.getByTestId('cm-open-github').click()
  await expect.poll(() => opened.length).toBe(1)
  expect(opened[0]).toMatchObject({ app: 'commit', id: H2, path: 'C:\\code\\api' })
})

// ---------- Part 2: a real repository on the real engine ----------
const ENGINE = 'http://127.0.0.1:4181'
const call = async (action: string, body: Record<string, unknown> = {}) => {
  const res = await fetch(`${ENGINE}/api/${action}`, { method: 'POST', headers: { 'X-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const json = (await res.json()) as Record<string, any>
  if (!res.ok) throw new Error(`${action}: ${json.error}`)
  return json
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
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'rd-cm-')))
    dir = join(root, 'cmdemo')
    mkdirSync(dir)
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'remote', 'add', 'origin', 'https://github.com/example/cmdemo')
    git(dir, 'config', 'user.name', 'Cora Committer')
    git(dir, 'config', 'user.email', 'cora@example.com')
    for (const [n, text] of [['First', 'one\n'], ['Second', 'two\n'], ['Third', 'three\n']] as const) {
      writeFileSync(join(dir, `${n.toLowerCase()}.txt`), text)
      git(dir, 'add', '.')
      git(dir, 'commit', '-q', '-m', n)
    }
    await call('scan', { folders: [root], depth: 2 })
  })
  test.afterAll(async () => { await call('remove-project', { path: dir }).catch(() => undefined) })
  const go = async (page: Page) => {
    await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/workspace?p=${encodeURIComponent(dir)}`)
    await expect(page.getByTestId('ws-commits')).toBeVisible()
  }
  const sub = (page: Page, s: string) => page.getByTestId('ws-commit').filter({ hasText: s }).getByRole('button')

  test('create tag at an older commit, then create a branch there', async ({ page }) => {
    await go(page)
    const second = git(dir, 'rev-parse', 'HEAD~1')
    await sub(page, 'Second').click({ button: 'right' })
    await page.getByTestId('cm-tag').click()
    await page.getByTestId('name-input').fill('release-1')
    await page.getByTestId('name-go').click()
    await expect(page.getByTestId('name-dialog')).toHaveCount(0)
    expect(git(dir, 'rev-parse', 'release-1^{commit}')).toBe(second)
    await sub(page, 'Second').click({ button: 'right' })
    await page.getByTestId('cm-create-branch').click()
    await page.getByTestId('name-input').fill('from-second')
    await page.getByTestId('name-go').click()
    await expect(page.getByTestId('name-dialog')).toHaveCount(0)
    expect(git(dir, 'rev-parse', 'from-second')).toBe(second)
    expect(git(dir, 'branch', '--show-current')).toBe('from-second')
    git(dir, 'checkout', '-q', 'main')
  })

  test('revert adds a commit that undoes the change, and Undo takes it back', async ({ page }) => {
    await go(page)
    await sub(page, 'Third').click({ button: 'right' })
    await page.getByTestId('cm-revert').click()
    await page.getByTestId('confirm-ok').click()
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0)
    expect(git(dir, 'log', '-1', '--format=%s')).toContain('Revert "Third"')
    await expect(sub(page, 'Revert "Third"')).toBeVisible()
    await page.getByTestId('undo-btn').click()
    await page.getByTestId('undo-go').click()
    await expect(page.getByTestId('undo-dialog')).toHaveCount(0)
    expect(git(dir, 'log', '-1', '--format=%s')).toBe('Third')
  })

  test('soft reset keeps the files and stages the later commit', async ({ page }) => {
    await go(page)
    await sub(page, 'Second').click({ button: 'right' })
    await page.getByTestId('cm-reset-soft').click()
    await page.getByTestId('confirm-ok').click()
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0)
    expect(git(dir, 'log', '-1', '--format=%s')).toBe('Second')
    expect(git(dir, 'status', '--porcelain')).toContain('A  third.txt')
    git(dir, 'commit', '-q', '-m', 'Third')
  })

  test('reset with update moves the branch and the files, and Undo brings the commit back', async ({ page }) => {
    await go(page)
    await sub(page, 'Second').click({ button: 'right' })
    await page.getByTestId('cm-reset-keep').click()
    await page.getByTestId('confirm-ok').click()
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0)
    expect(git(dir, 'log', '-1', '--format=%s')).toBe('Second')
    expect(git(dir, 'status', '--porcelain')).toBe('')
    expect(existsSync(join(dir, 'third.txt'))).toBe(false)
    await page.getByTestId('undo-btn').click()
    await page.getByTestId('undo-go').click()
    await expect(page.getByTestId('undo-dialog')).toHaveCount(0)
    expect(git(dir, 'log', '-1', '--format=%s')).toBe('Third')
    expect(existsSync(join(dir, 'third.txt'))).toBe(true)
  })
})
