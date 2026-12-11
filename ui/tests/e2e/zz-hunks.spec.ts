import { test, expect, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Reverting one hunk, or chosen lines, from the diff. Part 1 answers come from the test (port 4180); part 2 uses a real repository (port 4181).
const TOKEN = 'e2e-token-0123456789'
const MOCK = 'http://127.0.0.1:4180'
const STATE = {
  message: '',
  profiles: [{ id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '' }],
  default: 'a1',
  repos: [{ path: 'C:\\code\\api', name: 'api', github: 'bob/api', ssh: false, account: '', warnings: [], missing: false }],
}
const H = 'a'.repeat(40)
const DIFF = 'diff --git a/src/server.go b/src/server.go\nindex 1..2 100644\n--- a/src/server.go\n+++ b/src/server.go\n@@ -1,4 +1,5 @@\n one\n-two\n-three\n+TWO\n+THREE\n+THREE B\n four\n@@ -20 +21 @@\n-old\n+new\n'
const view = (operation = '') => ({
  view: {
    branch: 'main', upstream: '', head: H, ahead: 0, behind: 0, operation, width: 1, more: false, refs: [], stashes: [], undo: null,
    changes: [{ path: 'src/server.go', orig: '', code: 'M' }, { path: 'notes.txt', orig: '', code: '?' }],
    commits: [{ hash: H, parents: [], author: 'bob', email: 'b@x.dev', date: new Date().toISOString(), refs: [], subject: 'First', col: 0, lines: [] }],
  },
})
async function open(page: Page, doAnswer: (b: Record<string, any>) => { status?: number; json: unknown } = () => ({ json: { message: 'Reverted. A copy of the file is saved in refs/ghm-backup/x' } }), operation = '') {
  const done: Record<string, any>[] = []
  await page.route('**/api/state', (r) => r.fulfill({ json: STATE }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  await page.route('**/api/git-view', (r) => r.fulfill({ json: view(operation) }))
  await page.route('**/api/git-info', (r) => r.fulfill({ json: { info: { hash: H, author: 'bob', date: new Date().toISOString(), message: 'First', files: [{ path: 'src/server.go', orig: '', code: 'M' }] } } }))
  await page.route('**/api/git-diff', (r) => r.fulfill({ json: { diff: r.request().postDataJSON().git.file === 'notes.txt' ? '+hello\n' : DIFF } }))
  await page.route('**/api/git-query', (r) => r.fulfill({ json: { pulls: [], note: '' } }))
  await page.route('**/api/git-do', (r) => { const b = r.request().postDataJSON(); done.push(b); return r.fulfill(doAnswer(b)) })
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/workspace?p=${encodeURIComponent('C:\\code\\api')}`)
  await expect(page.getByTestId('ws-changes')).toBeVisible()
  return done
}
const file = (page: Page, n = 0) => page.getByTestId('ws-change').nth(n).locator('.ws-file')

test('every hunk has a Revert hunk button, and a confirmation names what happens and keeps Cancel focused', async ({ page }) => {
  await open(page)
  await file(page).click()
  await expect(page.getByTestId('hunk-revert')).toHaveCount(2)
  await page.getByTestId('hunk-revert').first().click()
  await expect(page.getByTestId('confirm-dialog')).toContainText('Revert this hunk?')
  await expect(page.getByTestId('confirm-dialog')).toContainText('A copy of the file is saved, and Undo can bring them back')
  await expect(page.getByTestId('confirm-cancel')).toBeFocused()
  await page.getByTestId('confirm-cancel').click()
  await expect(page.getByTestId('confirm-dialog')).toHaveCount(0)
})

test('reverting a hunk sends the hunk as shown, no lines, and the file list is read again', async ({ page }) => {
  const done = await open(page)
  await file(page).click()
  await page.getByTestId('hunk-revert').nth(1).click()
  await page.getByTestId('confirm-ok').click()
  await expect.poll(() => done.length).toBe(1)
  expect(done[0]).toMatchObject({ path: 'C:\\code\\api', git: { op: 'revert-lines', file: 'src/server.go', body: '@@ -20 +21 @@\n-old\n+new', lines: [], branch: 'main', operation: '' } })
  await expect(page.getByTestId('confirm-dialog')).toHaveCount(0)
  await expect(page.getByTestId('notice')).toContainText('Reverted')
})

test('chosen lines are numbered inside their hunk and the button counts them', async ({ page }) => {
  const done = await open(page)
  await file(page).click()
  await expect(page.getByTestId('hunk-revert-lines')).toHaveCount(0)
  await page.getByTestId('diff-pick').nth(0).check() // -two
  await page.getByTestId('diff-pick').nth(2).check() // +TWO
  await expect(page.getByTestId('hunk-revert-lines')).toHaveText('Revert 2 lines')
  await expect(page.getByTestId('hunk-revert-lines')).toHaveCount(1) // only the first hunk has chosen lines
  await page.getByTestId('hunk-revert-lines').click()
  await expect(page.getByTestId('confirm-dialog')).toContainText('Revert 2 chosen lines?')
  await page.getByTestId('confirm-ok').click()
  await expect.poll(() => done.length).toBe(1)
  expect(done[0]!.git).toMatchObject({ op: 'revert-lines', lines: [1, 3] })
  expect(done[0]!.git.body.split('\n')[0]).toBe('@@ -1,4 +1,5 @@')
})

test('a refusal from the engine is shown in the dialog and nothing is closed', async ({ page }) => {
  await open(page, () => ({ status: 400, json: { error: 'the file changed since it was shown, refresh and try again' } }))
  await file(page).click()
  await page.getByTestId('hunk-revert').first().click()
  await page.getByTestId('confirm-ok').click()
  await expect(page.getByTestId('confirm-error')).toContainText('the file changed since it was shown')
  await expect(page.getByTestId('confirm-dialog')).toBeVisible()
})

test('no revert controls for a new file, for a file inside a commit, or during a merge', async ({ page }) => {
  await open(page)
  await file(page, 1).click() // notes.txt is new
  await expect(page.getByTestId('hunk-revert')).toHaveCount(0)
  await expect(page.getByTestId('diff-pick')).toHaveCount(0)
  await file(page, 0).click()
  await expect(page.getByTestId('hunk-revert')).toHaveCount(2)
  await page.getByTestId('diff-close').click()
  await page.getByTestId('ws-commit').first().getByRole('button').click()
  await expect(page.getByTestId('ws-commit-panel')).toBeVisible()
  await file(page, 0).click()
  await expect(page.getByTestId('ws-diff')).toBeVisible()
  await expect(page.getByTestId('hunk-revert')).toHaveCount(0)
})

test('the split view keeps the hunk buttons but not the line boxes', async ({ page }) => {
  await open(page)
  await file(page).click()
  await page.getByTestId('diff-split').click()
  await expect(page.getByTestId('hunk-revert')).toHaveCount(2)
  await expect(page.getByTestId('diff-pick')).toHaveCount(0)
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
const numbered = (edit: Record<number, string> = {}, drop: number[] = [], extra: Record<number, string[]> = {}) =>
  Array.from({ length: 20 }, (_, i) => i + 1).flatMap((n) => [...(extra[n] ?? []), ...(drop.includes(n) ? [] : [edit[n] ?? `line ${String(n).padStart(2, '0')}`])]).join('\n') + '\n'

test.describe('real engine', () => {
  test.describe.configure({ mode: 'serial' })
  let dir = ''
  test.beforeAll(async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'rd-hk-')))
    dir = join(root, 'hkdemo')
    mkdirSync(dir)
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'remote', 'add', 'origin', 'https://github.com/example/hkdemo')
    writeFileSync(join(dir, 'f.txt'), numbered())
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'numbers')
    await call('scan', { folders: [root], depth: 2 })
  })
  test.afterAll(async () => { await call('remove-project', { path: dir }).catch(() => undefined) })

  test('revert a hunk, then chosen lines of another, then Undo brings the last one back', async ({ page }) => {
    writeFileSync(join(dir, 'f.txt'), numbered({ 3: 'line 03 CHANGED', 12: 'line 12 NEW' }, [14], { 16: ['added A', 'added B'] }))
    await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/workspace?p=${encodeURIComponent(dir)}`)
    await page.getByTestId('ws-change').locator('.ws-file').click()
    await expect(page.getByTestId('hunk-revert')).toHaveCount(2) // lines 12 to 16 are close, so Git makes them one hunk
    // the first hunk is the line 03 change
    await page.getByTestId('hunk-revert').first().click()
    await page.getByTestId('confirm-ok').click()
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0)
    await expect(page.getByTestId('hunk-revert')).toHaveCount(1)
    expect(readFileSync(join(dir, 'f.txt'), 'utf8')).not.toContain('CHANGED')
    expect(readFileSync(join(dir, 'f.txt'), 'utf8')).toContain('line 12 NEW')
    // in the next hunk, choose only the removed line 14 and "added A"
    const rows = page.locator('.dr.dl.del, .dr.dl.add')
    const texts = await rows.locator('.dt').allTextContents()
    const pick = async (needle: string) => { await rows.filter({ hasText: needle }).first().getByTestId('diff-pick').check() }
    expect(texts.some((x) => x.includes('line 14'))).toBe(true)
    await pick('line 14')
    await pick('added A')
    await page.getByTestId('hunk-revert-lines').click()
    await page.getByTestId('confirm-ok').click()
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0)
    const after = readFileSync(join(dir, 'f.txt'), 'utf8')
    expect(after).toContain('line 14\n') // put back
    expect(after).not.toContain('added A') // dropped
    expect(after).toContain('added B') // not chosen, stays
    expect(after).toContain('line 12 NEW') // not chosen, stays
    // Undo takes the last revert back, and says what it is about
    await expect(page.getByTestId('undo-btn')).toHaveAttribute('title', /reverted changes in f\.txt/)
    await page.getByTestId('undo-btn').click()
    await page.getByTestId('undo-go').click()
    await expect.poll(() => readFileSync(join(dir, 'f.txt'), 'utf8')).toContain('added A')
    expect(readFileSync(join(dir, 'f.txt'), 'utf8')).not.toContain('line 14\n')
  })

  test('reverting the last hunk of a file closes the diff and the file leaves the list', async ({ page }) => {
    git(dir, 'checkout', '--', 'f.txt')
    writeFileSync(join(dir, 'f.txt'), numbered({ 5: 'line 05 ONLY' }))
    await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/workspace?p=${encodeURIComponent(dir)}`)
    await page.getByTestId('ws-change').locator('.ws-file').click()
    await page.getByTestId('hunk-revert').click()
    await page.getByTestId('confirm-ok').click()
    await expect(page.getByTestId('ws-diffmain')).toHaveCount(0)
    await expect(page.getByTestId('ws-change')).toHaveCount(0)
    expect(readFileSync(join(dir, 'f.txt'), 'utf8')).toBe(numbered())
  })
})
