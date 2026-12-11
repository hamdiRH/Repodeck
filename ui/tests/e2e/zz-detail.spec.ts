import { test, expect, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// The commit panel: message, people with pictures, parents, pull request, and the file list as Path or Tree.
// Part 1 answers come from the test (port 4180); part 2 uses a real repository (port 4181).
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
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const commit = (hash: string, parents: string[], subject: string) => ({ hash, parents, author: 'Ann Author', email: 'ann@users.noreply.github.com', date: now, refs: [], subject, col: 0, lines: [] })
const INFOS: Record<string, Record<string, any>> = {
  [H1]: {
    hash: H1, author: 'Ann Author <ann@users.noreply.github.com>', date: now, committedDate: now, parents: [H2],
    authorPerson: { name: 'Ann Author', email: 'ann@users.noreply.github.com' }, committer: { name: 'Ann Author', email: 'ann@users.noreply.github.com' },
    coAuthors: [{ name: 'Dan D', email: 'dan@example.com' }],
    message: 'Fix the login (#7)\n\nLonger explanation here.\n\nCo-authored-by: Dan D <dan@example.com>',
    files: [{ path: 'src/a.go', orig: '', code: 'M' }, { path: 'src/util/b.go', orig: '', code: 'A' }, { path: 'README.md', orig: '', code: 'M' }],
  },
  [H2]: {
    hash: H2, author: 'Ann Author <ann@users.noreply.github.com>', date: now, committedDate: now, parents: [H3],
    authorPerson: { name: 'Ann Author', email: 'ann@users.noreply.github.com' }, committer: { name: 'GitHub', email: 'noreply@github.com' },
    coAuthors: [], message: 'Merge pull request #12 from bob/feature', files: [{ path: 'one.txt', orig: '', code: 'M' }],
  },
  [H3]: {
    hash: H3, author: 'Ann Author <ann@users.noreply.github.com>', date: now, committedDate: now, parents: [],
    authorPerson: { name: 'Ann Author', email: 'ann@users.noreply.github.com' }, committer: { name: 'Ann Author', email: 'ann@users.noreply.github.com' },
    coAuthors: [], message: 'Plain first commit', files: [],
  },
}
async function open(page: Page) {
  const opened: Record<string, any>[] = []
  await page.route('**/api/state', (r) => r.fulfill({ json: STATE }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  await page.route('**/api/git-view', (r) => r.fulfill({ json: { view: {
    branch: 'main', upstream: '', head: H1, ahead: 0, behind: 0, operation: '', width: 1, more: false, refs: [], stashes: [], undo: null,
    changes: [{ path: 'src/x.go', orig: '', code: 'M' }, { path: 'src/y.go', orig: '', code: 'M' }],
    commits: [commit(H1, [H2], 'Fix the login (#7)'), commit(H2, [H3], 'Merge pull request #12 from bob/feature'), commit(H3, [], 'Plain first commit')],
  } } }))
  await page.route('**/api/git-info', (r) => r.fulfill({ json: { info: INFOS[r.request().postDataJSON().git.hash] } }))
  await page.route('**/api/git-query', (r) => r.fulfill({ json: { pulls: [], note: '' } }))
  await page.route('**/api/open', (r) => { opened.push(r.request().postDataJSON()); return r.fulfill({ json: {} }) })
  await page.route('**/avatar?**', (r) => r.fulfill({ contentType: 'image/png', body: PNG }))
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/workspace?p=${encodeURIComponent('C:\\code\\api')}`)
  await expect(page.getByTestId('ws-commits')).toBeVisible()
  return opened
}
const row = (page: Page, h: string) => page.locator(`[data-testid="ws-commit"][data-hash="${h}"] .ws-commit-btn`)

test('the commit panel shows the title, the message without co-author lines, and the short hash', async ({ page }) => {
  await open(page)
  await row(page, H1).click()
  await expect(page.getByTestId('ws-message')).toHaveText('Fix the login (#7)')
  await expect(page.getByTestId('ws-body')).toHaveText('Longer explanation here.')
  await expect(page.getByTestId('commit-hash')).toHaveText('1'.repeat(7))
  await expect(page.getByTestId('ws-info')).not.toContainText('Co-authored-by')
})

test('the author has a picture, and a co-author is listed; a committer is shown only when it is someone else', async ({ page }) => {
  await open(page)
  await row(page, H1).click()
  await expect(page.getByTestId('person-author').getByTestId('who-name')).toHaveText('Ann Author')
  await expect(page.getByTestId('person-author').getByTestId('avatar')).toHaveAttribute('data-picture', 'on')
  await expect(page.getByTestId('person-committer')).toHaveCount(0) // same person, same time
  await expect(page.getByTestId('person-co')).toHaveCount(1)
  await expect(page.getByTestId('person-co').getByTestId('who-name')).toHaveText('Dan D')
  await expect(page.getByTestId('person-co').getByTestId('avatar')).toHaveAttribute('data-picture', 'off') // no GitHub login in that address: the initial only
  await row(page, H2).click()
  await expect(page.getByTestId('person-committer').getByTestId('who-name')).toHaveText('GitHub')
})

test('Copy hash puts the full hash on the clipboard and says so', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await open(page)
  await row(page, H1).click()
  await page.getByTestId('copy-hash').click()
  await expect(page.getByTestId('copied')).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(H1)
})

test('a parent link selects the parent commit, and the first commit has no parents', async ({ page }) => {
  await open(page)
  await row(page, H1).click()
  await expect(page.getByTestId('parents')).toContainText('Parent')
  await page.getByTestId('parent-link').click()
  await expect(row(page, H2)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('ws-message')).toContainText('Merge pull request #12')
  await page.getByTestId('parent-link').click()
  await expect(page.getByTestId('ws-message')).toHaveText('Plain first commit')
  await expect(page.getByTestId('parents')).toHaveCount(0)
})

test('a pull request chip opens the page of that pull request in this project', async ({ page }) => {
  const opened = await open(page)
  await row(page, H1).click()
  await expect(page.getByTestId('pr-chip')).toHaveText('PR #7')
  await page.getByTestId('pr-chip').click()
  await expect.poll(() => opened.length).toBe(1)
  expect(opened[0]).toMatchObject({ path: 'C:\\code\\api', app: 'pull', url: 'https://github.com/bob/api/pull/7' })
  await row(page, H2).click()
  await expect(page.getByTestId('pr-chip')).toHaveText('PR #12')
  await row(page, H3).click()
  await expect(page.getByTestId('pr-chip')).toHaveCount(0)
})

test('files can be listed as a path or as a tree; folders fold, and the choice is remembered', async ({ page }) => {
  await open(page)
  await row(page, H1).click()
  await expect(page.getByTestId('files-path')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('ws-change')).toHaveCount(3)
  await expect(page.getByTestId('ws-change').first()).toContainText('src/a.go')
  await page.getByTestId('files-tree').click()
  await expect(page.getByTestId('tree-dir')).toHaveCount(2) // src and src/util
  await expect(page.getByTestId('ws-change')).toHaveCount(3)
  await expect(page.getByTestId('ws-change').first()).toContainText('b.go') // folders come first, so src/util is listed before src/a.go
  await expect(page.getByTestId('ws-change').first()).not.toContainText('src/')
  await page.getByTestId('tree-dir').first().getByRole('button').click() // fold src
  await expect(page.getByTestId('ws-change')).toHaveCount(1) // only README.md is left
  await page.getByTestId('tree-dir').first().getByRole('button').click()
  await expect(page.getByTestId('ws-change')).toHaveCount(3)
  await page.reload()
  await row(page, H1).click()
  await expect(page.getByTestId('files-tree')).toHaveAttribute('aria-pressed', 'true')
  // the lists of working changes are flat (and fold big folders of new files), the tree is for the files of a commit
  await page.getByTestId('ws-back').click()
  await expect(page.getByTestId('chg-unstaged').getByTestId('ws-change')).toHaveCount(2)
  await expect(page.getByTestId('tree-dir')).toHaveCount(0)
})

test('a commit with one file has no Path or Tree switch', async ({ page }) => {
  await open(page)
  await row(page, H2).click()
  await expect(page.getByTestId('ws-change')).toHaveCount(1)
  await expect(page.getByTestId('files-tree')).toHaveCount(0)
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
}

test.describe('real engine', () => {
  test.describe.configure({ mode: 'serial' })
  let dir = ''
  test.beforeAll(async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'rd-dt-')))
    dir = join(root, 'dtdemo')
    mkdirSync(dir)
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'remote', 'add', 'origin', 'https://github.com/example/dtdemo')
    writeFileSync(join(dir, 'a.txt'), 'one\n')
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'First')
    writeFileSync(join(dir, 'a.txt'), 'two\n')
    git(dir, 'commit', '-q', '-am', 'Second (#5)\n\nBody line.\n\nCo-authored-by: Dan D <dan@example.com>', '--author=Ann Author <ann@users.noreply.github.com>')
    await call('scan', { folders: [root], depth: 2 })
  })
  test.afterAll(async () => { await call('remove-project', { path: dir }).catch(() => undefined) })

  test('a real commit shows its author, committer, co-author, parent and pull request', async ({ page }) => {
    await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/workspace?p=${encodeURIComponent(dir)}`)
    await page.getByTestId('ws-commit').filter({ hasText: 'Second (#5)' }).getByRole('button').click()
    await expect(page.getByTestId('ws-message')).toHaveText('Second (#5)')
    await expect(page.getByTestId('ws-body')).toHaveText('Body line.')
    await expect(page.getByTestId('person-author').getByTestId('who-name')).toHaveText('Ann Author')
    await expect(page.getByTestId('person-committer').getByTestId('who-name')).toHaveText('Cora Committer')
    await expect(page.getByTestId('person-co').getByTestId('who-name')).toHaveText('Dan D')
    await expect(page.getByTestId('parent-link')).toHaveCount(1)
    await expect(page.getByTestId('pr-chip')).toHaveText('PR #5')
    await page.getByTestId('parent-link').click()
    await expect(page.getByTestId('ws-message')).toHaveText('First')
    await expect(page.getByTestId('parents')).toHaveCount(0)
  })
})
