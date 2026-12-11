import { test, expect, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Patch 0049: Unstaged and Staged lists with real staging. Part 1: answers come from the test (port 4180). Part 2: real Git (port 4181).
const TOKEN = 'e2e-token-0123456789'
const MOCK = 'http://127.0.0.1:4180'
const STATE = {
  message: '',
  profiles: [{ id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '' }],
  default: 'a1',
  repos: [{ path: 'C:\\code\\api', name: 'api', github: 'bob/api', ssh: false, account: '', warnings: [], missing: false }],
}
const ch = (path: string, o: Record<string, unknown> = {}) => ({ path, orig: '', code: 'M', staged: false, unstaged: true, x: '', y: 'M', ...o })
const fresh = (path: string) => ch(path, { code: '?', y: '?' })

async function open(page: Page, changes: ReturnType<typeof ch>[], extra: Record<string, unknown> = {}) {
  const asked: Record<string, any>[] = []
  await page.route('**/api/state', (r) => r.fulfill({ json: STATE }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  await page.route('**/api/git-view', (r) => r.fulfill({ json: { view: { branch: 'main', upstream: '', head: 'a'.repeat(40), ahead: 0, behind: 0, operation: '', width: 1, more: false, refs: [], stashes: [], undo: null, changes,
    commits: [{ hash: 'a'.repeat(40), parents: [], author: 'bob', email: 'b@x.dev', date: new Date().toISOString(), refs: ['HEAD -> refs/heads/main'], subject: 'First', col: 0, lines: [] }], ...extra } } }))
  await page.route('**/api/git-diff', (r) => { asked.push({ api: 'git-diff', ...r.request().postDataJSON().git }); const mode = r.request().postDataJSON().git.mode; return r.fulfill({ json: { diff: `diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -1,1 +1,1 @@\n-old ${mode}\n+new ${mode}\n` } }) })
  await page.route('**/api/git-do', (r) => { asked.push({ api: 'git-do', ...r.request().postDataJSON().git }); return r.fulfill({ json: { message: 'ok' } }) })
  await page.route('**/api/git-discard', (r) => { asked.push({ api: 'git-discard', ...r.request().postDataJSON().git }); return r.fulfill({ json: { message: 'Discarded' } }) })
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/workspace?p=${encodeURIComponent('C:\\code\\api')}`)
  // while a conflict or an operation waits, the Conflicts screen comes first; these tests look at the lists
  const hide = page.getByTestId('conflicts-hide')
  await expect(page.getByTestId('chg').or(hide)).toBeVisible()
  if (await hide.isVisible()) await hide.click()
  await expect(page.getByTestId('chg')).toBeVisible()
  return asked
}

test('a file changed twice is in both lists, each with its own letter and its own diff', async ({ page }) => {
  const asked = await open(page, [ch('both.go', { code: 'A', staged: true, x: 'A', y: 'M' }), ch('only.go')])
  const st = page.getByTestId('chg-staged').getByTestId('ws-change')
  const un = page.getByTestId('chg-unstaged').getByTestId('ws-change')
  await expect(st).toHaveCount(1)
  await expect(un).toHaveCount(2)
  await expect(st).toHaveAttribute('data-code', 'A')
  await expect(un.first()).toHaveAttribute('data-code', 'M')
  await expect(page.getByTestId('chg-partly')).toHaveCount(1) // "+" : this staged file has more changes after staging
  await st.locator('.ws-file').click()
  await expect(page.getByTestId('ws-diff')).toContainText('new staged')
  expect(asked.at(-1)).toMatchObject({ api: 'git-diff', file: 'both.go', mode: 'staged' })
  await expect(page.getByTestId('diff-file')).toBeVisible()
  await expect(page.locator('.diff-name')).toContainText('staged, goes into the next commit')
  await expect(page.getByTestId('hunk-revert')).toHaveCount(0) // nothing to revert on the staged side
  await un.first().locator('.ws-file').click()
  await expect(page.getByTestId('ws-diff')).toContainText('new unstaged')
  expect(asked.at(-1)).toMatchObject({ file: 'both.go', mode: 'unstaged' })
  await expect(page.getByTestId('hunk-revert')).toHaveCount(1)
  await expect(page.getByTestId('chg-staged').getByTestId('ws-change')).not.toHaveClass(/on/)
  await expect(un.first()).toHaveClass(/on/)
})

test('many new files in one folder are one line; it opens, stages and discards as a group', async ({ page }) => {
  const db = Array.from({ length: 40 }, (_, i) => fresh(`local.dev.db/part${i}`))
  const asked = await open(page, [ch('src/a.ts'), ...db, fresh('notes.txt')])
  await expect(page.getByTestId('chg-title-unstaged')).toHaveText('Unstaged files (42)') // the count is of files, the list is short
  await expect(page.getByTestId('ws-change')).toHaveCount(2)
  await expect(page.getByTestId('chg-group')).toHaveCount(1)
  await expect(page.getByTestId('chg-group-count')).toHaveText('40 new files')
  await expect(page.getByTestId('chg-ignore-hint')).toContainText('.gitignore')
  await page.getByTestId('chg-group-toggle').click()
  await expect(page.getByTestId('ws-change')).toHaveCount(42)
  await page.getByTestId('chg-group-toggle').click()
  await page.getByTestId('stage-group').click()
  await expect.poll(() => asked.filter((a) => a.api === 'git-do').length).toBe(1)
  const sent = asked.find((a) => a.api === 'git-do')!
  expect(sent).toMatchObject({ op: 'stage', branch: 'main', operation: '' })
  expect(sent.files).toHaveLength(40)
  expect(sent.files[0]).toBe('local.dev.db/part0')
  await page.getByTestId('discard-group').click()
  await expect(page.getByRole('alertdialog')).toContainText('Delete 40 new files?')
  await page.getByRole('button', { name: 'Cancel' }).click()
  expect(asked.filter((a) => a.api === 'git-discard')).toHaveLength(0)
})

test('discard one file asks first, says when the file is also staged, and names only that file', async ({ page }) => {
  const asked = await open(page, [ch('a.go'), ch('b.go', { staged: true, x: 'M', y: 'M' })])
  await page.getByTestId('chg-unstaged').getByTestId('ws-change').filter({ hasText: 'a.go' }).getByTestId('discard-file').click()
  const dlg = page.getByRole('alertdialog')
  await expect(dlg).toContainText('Discard the changes to a.go?')
  await expect(dlg).not.toContainText('also staged')
  await page.getByRole('button', { name: 'Cancel' }).click()
  expect(asked.filter((a) => a.api === 'git-discard')).toHaveLength(0)
  await page.getByTestId('chg-unstaged').getByTestId('ws-change').filter({ hasText: 'b.go' }).getByTestId('discard-file').click()
  await expect(dlg).toContainText('also staged')
  await dlg.getByRole('button', { name: 'Discard' }).click()
  await expect.poll(() => asked.filter((a) => a.api === 'git-discard').length).toBe(1)
  expect(asked.find((a) => a.api === 'git-discard')).toMatchObject({ files: ['b.go'], branch: 'main' })
})

test('a conflicted file has no stage button; no discard while an operation runs', async ({ page }) => {
  await open(page, [ch('x.go', { code: 'U', y: 'U' }), ch('y.go')])
  await expect(page.getByTestId('chg-unstaged').getByTestId('ws-change').filter({ hasText: 'x.go' }).getByTestId('stage-file')).toHaveCount(0)
  await expect(page.getByTestId('chg-unstaged').getByTestId('ws-change').filter({ hasText: 'y.go' }).getByTestId('stage-file')).toHaveCount(1)
  const p2 = await page.context().newPage()
  await open(p2, [ch('y.go')], { operation: 'rebase' })
  await expect(p2.getByTestId('discard-file')).toHaveCount(0)
})

test('the lists scroll inside their frame when there are many files', async ({ page }) => {
  await open(page, Array.from({ length: 120 }, (_, i) => ch(`src/f${i}.ts`)))
  const list = page.getByTestId('ws-changes')
  expect(await list.evaluate((el: HTMLElement) => el.scrollHeight > el.clientHeight)).toBe(true)
  expect(await list.evaluate((el: HTMLElement) => getComputedStyle(el).overflowY)).toBe('auto')
  await expect(page.getByTestId('commit-title')).toBeVisible() // the commit box is still reachable
})

// ---------- Part 2: real Git on the real engine ----------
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
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'rd-stage-')))
    dir = join(root, 'stagedemo')
    mkdirSync(dir)
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'remote', 'add', 'origin', 'https://github.com/example/stagedemo')
    git(dir, 'config', 'user.name', 'Cora Committer')
    git(dir, 'config', 'user.email', 'cora@example.com')
    writeFileSync(join(dir, 'a.txt'), 'one\n')
    writeFileSync(join(dir, 'b.txt'), 'bee\n')
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'First')
    await call('scan', { folders: [root], depth: 2 })
  })
  test.afterAll(async () => { await call('remove-project', { path: dir }) })

  test('staging in the app and in a terminal is the same thing; each side has its own diff', async ({ page }) => {
    await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/workspace?p=${encodeURIComponent(dir)}`)
    await expect(page.getByTestId('ws-commits')).toBeVisible()
    writeFileSync(join(dir, 'a.txt'), 'one\ntwo\n')
    const un = page.getByTestId('chg-unstaged').getByTestId('ws-change')
    await expect(un).toHaveCount(1, { timeout: 12000 }) // the live look finds it
    await un.getByTestId('stage-file').click()
    await expect(page.getByTestId('chg-staged').getByTestId('ws-change')).toHaveCount(1)
    expect(git(dir, 'diff', '--cached', '--name-only')).toBe('a.txt')
    writeFileSync(join(dir, 'a.txt'), 'one\ntwo\nthree\n') // changed again after staging: in both lists
    await expect(un).toHaveCount(1, { timeout: 12000 })
    await page.getByTestId('chg-staged').getByTestId('ws-change').locator('.ws-file').click()
    await expect(page.getByTestId('ws-diff')).toContainText('two')
    await expect(page.getByTestId('ws-diff')).not.toContainText('three')
    await un.locator('.ws-file').click()
    await expect(page.getByTestId('ws-diff')).toContainText('three')
    await expect(page.getByTestId('ws-diff')).not.toContainText('+two')
    // a terminal stages another file: the app follows by itself
    writeFileSync(join(dir, 'b.txt'), 'bee two\n')
    git(dir, 'add', 'b.txt')
    await expect(page.getByTestId('chg-staged').getByTestId('ws-change')).toHaveCount(2, { timeout: 12000 })
    // unstage in the app
    await page.getByTestId('unstage-all').click()
    await expect(page.getByTestId('chg-staged').getByTestId('ws-change')).toHaveCount(0)
    expect(git(dir, 'diff', '--cached', '--name-only')).toBe('')
    await expect(page.getByTestId('chg-unstaged').getByTestId('ws-change')).toHaveCount(2)
  })

  test('discarding one file keeps the others and keeps a copy in Recover', async ({ page }) => {
    await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/workspace?p=${encodeURIComponent(dir)}`)
    const un = page.getByTestId('chg-unstaged').getByTestId('ws-change')
    await expect(un).toHaveCount(2)
    await un.filter({ hasText: 'b.txt' }).getByTestId('discard-file').click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Discard' }).click()
    await expect(un).toHaveCount(1)
    expect(readFileSync(join(dir, 'b.txt'), 'utf8')).toBe('bee\n')
    expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('one\ntwo\nthree\n')
    const saved = (await call('git-query', { path: dir, git: { op: 'saved' } })).json.saved as unknown[]
    expect(saved.length).toBeGreaterThan(0)
  })

  test('a big folder of new files is one line; staging it stages every file in it', async ({ page }) => {
    const db = join(dir, 'local.dev.db')
    mkdirSync(db)
    for (let i = 0; i < 12; i++) writeFileSync(join(db, `p${i}.bin`), `data ${i}\n`)
    await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/workspace?p=${encodeURIComponent(dir)}`)
    await expect(page.getByTestId('chg-group')).toHaveCount(1, { timeout: 12000 })
    await expect(page.getByTestId('chg-group-count')).toHaveText('12 new files')
    await page.getByTestId('stage-group').click()
    await expect(page.getByTestId('chg-staged').getByTestId('ws-change')).toHaveCount(12) // Staged files lists them one by one
    await expect(page.getByTestId('chg-group')).toHaveCount(0)
    expect(git(dir, 'diff', '--cached', '--name-only').split('\n')).toHaveLength(12)
  })
})
