import { test, expect, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Diff tools of one file: File, Blame and History. Part 1 answers come from the test (port 4180); part 2 uses a real repository (port 4181).
const TOKEN = 'e2e-token-0123456789'
const MOCK = 'http://127.0.0.1:4180'
const STATE = {
  message: '',
  profiles: [{ id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '' }],
  default: 'a1',
  repos: [{ path: 'C:\\code\\api', name: 'api', github: 'bob/api', ssh: false, account: '', warnings: [], missing: false }],
}
const H = 'a'.repeat(40)
const H2 = 'b'.repeat(40)
const now = new Date().toISOString()
const view = () => ({
  view: {
    branch: 'main', upstream: '', head: H, ahead: 0, behind: 0, operation: '', width: 1, more: false, refs: [], stashes: [], undo: null,
    changes: [{ path: 'src/server.go', orig: '', code: 'M' }, { path: 'logo.png', orig: '', code: 'M' }],
    commits: [
      { hash: H, parents: [H2], author: 'bob', email: 'b@x.dev', date: now, refs: [], subject: 'Newest', col: 0, lines: [] },
      { hash: H2, parents: [], author: 'amy', email: 'a@x.dev', date: now, refs: [], subject: 'Older', col: 0, lines: [] },
    ],
  },
})
const answers: Record<string, (b: Record<string, any>) => { status?: number; json: unknown }> = {}
async function open(page: Page) {
  for (const k of Object.keys(answers)) delete answers[k]
  const asked: Record<string, any>[] = []
  await page.route('**/api/state', (r) => r.fulfill({ json: STATE }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  await page.route('**/api/git-view', (r) => r.fulfill({ json: view() }))
  await page.route('**/api/git-info', (r) => r.fulfill({ json: { info: { hash: H2, author: 'amy', date: now, message: 'Older', files: [{ path: 'src/server.go', orig: '', code: 'M' }] } } }))
  await page.route('**/api/git-diff', (r) => r.fulfill({ json: { diff: '@@ -1 +1 @@\n-a\n+b\n' } }))
  await page.route('**/api/git-query', (r) => {
    const b = r.request().postDataJSON()
    if (b.git.op === 'pulls') return r.fulfill({ json: { pulls: [], note: '' } })
    asked.push(b)
    return r.fulfill(answers[b.git.op]?.(b) ?? { json: {} })
  })
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/workspace?p=${encodeURIComponent('C:\\code\\api')}`)
  await expect(page.getByTestId('ws-changes')).toBeVisible()
  return asked
}
const file = (page: Page, n = 0) => page.getByTestId('ws-change').nth(n).locator('.ws-file')

test('an open file has four tabs; Diff is first, and the diff tools show only there', async ({ page }) => {
  await open(page)
  await file(page).click()
  await expect(page.getByRole('tab')).toHaveText(['Diff', 'File', 'Blame', 'History'])
  await expect(page.getByTestId('tab-diff')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('diff-next')).toBeVisible()
  await page.getByTestId('tab-file').click()
  await expect(page.getByTestId('diff-next')).toHaveCount(0)
  await expect(page.getByTestId('ws-diff')).toHaveCount(0)
  await page.getByTestId('tab-diff').click()
  await expect(page.getByTestId('ws-diff')).toBeVisible()
})

test('File shows the whole file with line numbers, as it is in the folder now', async ({ page }) => {
  const asked = await open(page)
  answers['file-text'] = () => ({ json: { file: { text: 'package main\n\nfunc main() {}\n', binary: false, cut: false } } })
  await file(page).click()
  await page.getByTestId('tab-file').click()
  await expect(page.getByTestId('file-line')).toHaveCount(3)
  await expect(page.getByTestId('file-line').nth(2)).toContainText('func main() {}')
  await expect(page.getByTestId('file-line').nth(2).locator('.dn')).toHaveText('3')
  expect(asked.find((b) => b.git.op === 'file-text')).toMatchObject({ path: 'C:\\code\\api', git: { op: 'file-text', file: 'src/server.go' } })
  expect(asked.find((b) => b.git.op === 'file-text')!.git.hash).toBeUndefined()
})

test('a binary file, an empty file and a cut file say so; an error is shown', async ({ page }) => {
  await open(page)
  answers['file-text'] = (b) => b.git.file === 'logo.png' ? { json: { file: { text: '', binary: true, cut: false } } } : { json: { file: { text: 'x\n', binary: false, cut: true } } }
  await file(page, 1).click()
  await page.getByTestId('tab-file').click()
  await expect(page.getByTestId('diff-binary')).toBeVisible()
  await file(page, 0).click()
  await expect(page.getByTestId('tab-diff')).toHaveAttribute('aria-selected', 'true') // another file starts on Diff again
  await page.getByTestId('tab-file').click()
  await expect(page.getByTestId('ws-diff-cut')).toBeVisible()
  answers['file-text'] = () => ({ status: 400, json: { error: 'this file is not in the folder any more' } })
  await page.getByTestId('tab-diff').click()
  await page.getByTestId('tab-file').click()
  await expect(page.getByTestId('tool-error')).toContainText('not in the folder any more')
})

test('Blame groups lines by commit, names uncommitted lines, and a commit opens in the history', async ({ page }) => {
  const asked = await open(page)
  answers['blame'] = () => ({ json: { blame: [
    { n: 1, hash: H2, author: 'amy', date: now, summary: 'Older', text: 'one' },
    { n: 2, hash: H2, author: 'amy', date: now, summary: 'Older', text: 'two' },
    { n: 3, hash: H, author: 'bob', date: now, summary: 'Newest', text: 'three' },
    { n: 4, hash: '', author: '', date: now, summary: '', text: 'four' },
  ], cut: false } })
  await file(page).click()
  await page.getByTestId('tab-blame').click()
  await expect(page.getByTestId('blame-line')).toHaveCount(4)
  await expect(page.getByTestId('blame-commit')).toHaveCount(2) // one per run, not per line
  await expect(page.getByTestId('blame-commit').first()).toContainText('amy')
  await expect(page.getByTestId('blame-uncommitted')).toHaveText('Not committed yet')
  expect(asked.find((b) => b.git.op === 'blame')).toMatchObject({ git: { op: 'blame', file: 'src/server.go' } })
  await page.getByTestId('blame-commit').first().click()
  await expect(page.getByTestId('ws-diffmain')).toHaveCount(0)
  await expect(page.locator(`[data-testid="ws-commit"][data-hash="${H2}"]`)).toHaveClass(/on/)
  await expect(page.getByTestId('ws-commit-panel')).toBeVisible()
})

test('History lists the commits of the file and choosing one shows it', async ({ page }) => {
  await open(page)
  answers['file-log'] = () => ({ json: { log: [{ hash: H, author: 'bob', date: now, subject: 'Newest change' }, { hash: H2, author: 'amy', date: now, subject: 'First version' }] } })
  await file(page).click()
  await page.getByTestId('tab-history').click()
  await expect(page.getByTestId('filelog-item')).toHaveCount(2)
  await expect(page.getByTestId('filelog-item').first()).toContainText('Newest change')
  await page.getByTestId('filelog-item').nth(1).getByRole('button').click()
  await expect(page.locator(`[data-testid="ws-commit"][data-hash="${H2}"]`)).toHaveClass(/on/)
})

test('a file in a commit asks for that commit, and an empty history says so', async ({ page }) => {
  const asked = await open(page)
  answers['file-log'] = () => ({ json: { log: [] } })
  answers['blame'] = () => ({ json: { blame: [], cut: false } })
  await page.getByTestId('ws-commit').nth(1).getByRole('button').click()
  await expect(page.getByTestId('ws-commit-panel')).toBeVisible()
  await file(page).click()
  await page.getByTestId('tab-history').click()
  await expect(page.getByTestId('filelog-empty')).toBeVisible()
  expect(asked.find((b) => b.git.op === 'file-log')).toMatchObject({ git: { hash: H2, file: 'src/server.go' } })
  await page.getByTestId('tab-blame').click()
  await expect(page.getByTestId('blame-empty')).toBeVisible()
  expect(asked.find((b) => b.git.op === 'blame')).toMatchObject({ git: { hash: H2 } })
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
  const r = spawnSync('git', ['-c', 'user.name=Tester', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
}

test.describe('real engine', () => {
  test.describe.configure({ mode: 'serial' })
  let dir = ''
  test.beforeAll(async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'rd-ft-')))
    dir = join(root, 'ftdemo')
    mkdirSync(dir)
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'remote', 'add', 'origin', 'https://github.com/example/ftdemo')
    writeFileSync(join(dir, 'a.txt'), 'one\ntwo\n')
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'Create a')
    writeFileSync(join(dir, 'a.txt'), 'one\ntwo\nthree\n')
    git(dir, 'commit', '-q', '-am', 'Add three')
    writeFileSync(join(dir, 'a.txt'), 'one\ntwo\nthree\nfour, not committed\n')
    await call('scan', { folders: [root], depth: 2 })
  })
  test.afterAll(async () => { await call('remove-project', { path: dir }).catch(() => undefined) })

  test('File, Blame and History of a real file, in the folder and in a commit', async ({ page }) => {
    await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/workspace?p=${encodeURIComponent(dir)}`)
    await expect(page.getByTestId('ws-change')).toHaveCount(1)
    await page.getByTestId('ws-change').locator('.ws-file').click()
    await page.getByTestId('tab-file').click()
    await expect(page.getByTestId('file-line')).toHaveCount(4)
    await expect(page.getByTestId('file-view')).toContainText('four, not committed')
    await page.getByTestId('tab-blame').click()
    await expect(page.getByTestId('blame-line')).toHaveCount(4)
    await expect(page.getByTestId('blame-uncommitted')).toBeVisible() // the line that is not committed
    await expect(page.getByTestId('blame-commit').first()).toContainText('Tester')
    await page.getByTestId('tab-history').click()
    await expect(page.getByTestId('filelog-item')).toHaveCount(2)
    await expect(page.getByTestId('filelog-item').first()).toContainText('Add three')
    // choosing the older commit opens it, and the same file there has only two lines
    await page.getByTestId('filelog-item').nth(1).getByRole('button').click()
    await expect(page.getByTestId('ws-commit-panel')).toBeVisible()
    await page.getByTestId('ws-change').locator('.ws-file').click()
    await page.getByTestId('tab-file').click()
    await expect(page.getByTestId('file-line')).toHaveCount(2)
    await page.getByTestId('tab-blame').click()
    await expect(page.getByTestId('blame-commit')).toHaveCount(1)
    await expect(page.getByTestId('blame-uncommitted')).toHaveCount(0)
  })
})
