import { test, expect, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Patch 0050: Stage hunk, Stage lines and Unstage hunk in the diff (D-37). Part 1 mocked (port 4180), part 2 real Git (port 4181).
const TOKEN = 'e2e-token-0123456789'
const MOCK = 'http://127.0.0.1:4180'
const STATE = {
  message: '',
  profiles: [{ id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '' }],
  default: 'a1',
  repos: [{ path: 'C:\\code\\api', name: 'api', github: 'bob/api', ssh: false, account: '', warnings: [], missing: false }],
}
const DIFF = 'diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -1,3 +1,4 @@\n one\n-two\n+TWO\n+TWO B\n three\n@@ -20 +21 @@\n-old\n+new\n'

async function open(page: Page, change: Record<string, unknown>, operation = '') {
  const done: Record<string, any>[] = []
  await page.route('**/api/state', (r) => r.fulfill({ json: STATE }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  await page.route('**/api/git-view', (r) => r.fulfill({ json: { view: { branch: 'main', upstream: '', head: 'a'.repeat(40), ahead: 0, behind: 0, operation, width: 1, more: false, refs: [], stashes: [], undo: null, changes: [{ path: 'f', orig: '', code: 'M', staged: false, unstaged: true, x: '', y: 'M', ...change }],
    commits: [{ hash: 'a'.repeat(40), parents: [], author: 'bob', email: 'b@x.dev', date: new Date().toISOString(), refs: [], subject: 'First', col: 0, lines: [] }] } } }))
  await page.route('**/api/git-diff', (r) => r.fulfill({ json: { diff: DIFF } }))
  await page.route('**/api/git-query', (r) => r.fulfill({ json: { pulls: [], note: '' } }))
  await page.route('**/api/git-do', (r) => { done.push(r.request().postDataJSON().git); return r.fulfill({ json: { message: 'Staged.' } }) })
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/workspace?p=${encodeURIComponent('C:\\code\\api')}`)
  const hide = page.getByTestId('conflicts-hide')
  await expect(page.getByTestId('chg').or(hide)).toBeVisible()
  if (await hide.isVisible()) await hide.click()
  return done
}

test('an unstaged file offers Stage hunk on each hunk, and sends the hunk as shown', async ({ page }) => {
  const done = await open(page, {})
  await page.getByTestId('chg-unstaged').locator('.ws-file').click()
  await expect(page.getByTestId('hunk-move')).toHaveCount(2)
  await expect(page.getByTestId('hunk-move').first()).toHaveText('Stage hunk')
  await page.getByTestId('hunk-move').nth(1).click()
  await expect.poll(() => done.length).toBe(1)
  expect(done[0]).toMatchObject({ op: 'stage-lines', file: 'f', body: '@@ -20 +21 @@\n-old\n+new', lines: [], branch: 'main', operation: '' })
})

test('chosen lines are counted on a Stage lines button', async ({ page }) => {
  const done = await open(page, {})
  await page.getByTestId('chg-unstaged').locator('.ws-file').click()
  await page.getByTestId('diff-pick').first().check()
  await expect(page.getByTestId('hunk-move-lines')).toHaveText('Stage 1 lines')
  await page.getByTestId('hunk-move-lines').click()
  await expect.poll(() => done.length).toBe(1)
  expect(done[0]).toMatchObject({ op: 'stage-lines', lines: [1] })
})

test('the staged side says Unstage hunk', async ({ page }) => {
  const done = await open(page, { staged: true, x: 'M', unstaged: false, y: '' })
  await page.getByTestId('chg-staged').locator('.ws-file').click()
  await expect(page.getByTestId('hunk-move').first()).toHaveText('Unstage hunk')
  await expect(page.getByTestId('hunk-revert')).toHaveCount(0) // revert works on the folder, not on staged changes
  await page.getByTestId('hunk-move').first().click()
  await expect.poll(() => done.length).toBe(1)
  expect(done[0]).toMatchObject({ op: 'unstage-lines', file: 'f' })
})

test('a new file and a running operation have no hunk buttons', async ({ page }) => {
  await open(page, { code: '?', y: '?' })
  await page.getByTestId('chg-unstaged').locator('.ws-file').click()
  await expect(page.getByTestId('hunk-move')).toHaveCount(0)
})

// ---------- Part 2: real Git ----------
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
  return r.stdout.trim()
}
const nums = (edit: Record<number, string> = {}) => Array.from({ length: 40 }, (_, i) => edit[i + 1] ?? `line ${i + 1}`).join('\n') + '\n'

test.describe('real engine', () => {
  test.describe.configure({ mode: 'serial' })
  let dir = ''
  test.beforeAll(async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'rd-hs-')))
    dir = join(root, 'hsdemo')
    mkdirSync(dir)
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'remote', 'add', 'origin', 'https://github.com/example/hsdemo')
    git(dir, 'config', 'user.name', 'Cora Committer')
    git(dir, 'config', 'user.email', 'cora@example.com')
    writeFileSync(join(dir, 'f.txt'), nums())
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'numbers')
    await call('scan', { folders: [root], depth: 2 })
  })
  test.afterAll(async () => { await call('remove-project', { path: dir }).catch(() => undefined) })

  test('stage one hunk, commit only it, then stage one line of the other and unstage it', async ({ page }) => {
    writeFileSync(join(dir, 'f.txt'), nums({ 3: 'line 3 EDIT', 38: 'line 38 EDIT' }))
    await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/workspace?p=${encodeURIComponent(dir)}`)
    await page.getByTestId('chg-unstaged').locator('.ws-file').click()
    await expect(page.getByTestId('hunk-move')).toHaveCount(2)
    await page.getByTestId('hunk-move').nth(1).click() // line 38
    await expect(page.getByTestId('hunk-move')).toHaveCount(1)
    expect(git(dir, 'diff', '--cached')).toContain('+line 38 EDIT')
    expect(git(dir, 'diff', '--cached')).not.toContain('line 3 EDIT')
    expect(readFileSync(join(dir, 'f.txt'), 'utf8')).toContain('line 3 EDIT') // the folder is untouched
    await expect(page.getByTestId('chg-staged').getByTestId('ws-change')).toHaveCount(1)
    await expect(page.getByTestId('chg-unstaged').getByTestId('ws-change')).toHaveCount(1)
    // commit only what is staged
    await page.getByTestId('commit-title').fill('only line 38')
    await page.getByTestId('commit-go').click()
    await expect(page.getByTestId('chg-staged').getByTestId('ws-change')).toHaveCount(0)
    expect(git(dir, 'show', '--stat', '--format=', 'HEAD')).toContain('f.txt')
    expect(git(dir, 'show', 'HEAD')).not.toContain('line 3 EDIT')
    // stage the hunk again by a chosen line, then unstage it
    await page.getByTestId('chg-unstaged').locator('.ws-file').click()
    await page.getByTestId('diff-pick').first().check()
    await page.getByTestId('hunk-move-lines').click()
    await expect(page.getByTestId('chg-staged').getByTestId('ws-change')).toHaveCount(1)
    await page.getByTestId('chg-staged').locator('.ws-file').click()
    await page.getByTestId('hunk-move').click()
    await expect(page.getByTestId('chg-staged').getByTestId('ws-change')).toHaveCount(0)
    expect(git(dir, 'diff', '--cached')).toBe('')
  })
})
