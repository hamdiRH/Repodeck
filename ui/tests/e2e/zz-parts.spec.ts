import { test, expect, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Committing only a part of a file. Part 1 answers come from the test (port 4180); part 2 uses a real repository (port 4181).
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
const HUNK1 = '@@ -1,4 +1,5 @@\n one\n-two\n-three\n+TWO\n+THREE\n+THREE B\n four'
const HUNK2 = '@@ -20 +21 @@\n-old\n+new'
const view = (operation = '') => ({
  view: {
    branch: 'main', upstream: '', head: H, ahead: 0, behind: 0, operation, width: 1, more: false, refs: [], stashes: [], undo: null,
    changes: [{ path: 'src/server.go', orig: '', code: 'M' }, { path: 'notes.txt', orig: '', code: '?' }],
    commits: [{ hash: H, parents: [], author: 'bob', email: 'b@x.dev', date: new Date().toISOString(), refs: [], subject: 'First', col: 0, lines: [] }],
  },
})
type Answer = { status?: number; json: unknown }
async function open(page: Page, answer: (b: Record<string, any>) => Answer = () => ({ json: { message: 'Committed', committed: true } }), operation = '') {
  const sent: Record<string, any>[] = []
  await page.route('**/api/state', (r) => r.fulfill({ json: STATE }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  await page.route('**/api/git-view', (r) => r.fulfill({ json: view(operation) }))
  await page.route('**/api/git-info', (r) => r.fulfill({ json: { info: { hash: H, author: 'bob', date: new Date().toISOString(), message: 'First', files: [] } } }))
  await page.route('**/api/git-diff', (r) => r.fulfill({ json: { diff: r.request().postDataJSON().git.file === 'notes.txt' ? '+hello\n' : DIFF } }))
  await page.route('**/api/git-query', (r) => r.fulfill({ json: { pulls: [], note: '' } }))
  await page.route('**/api/git-commit', (r) => { const b = r.request().postDataJSON(); sent.push(b); return r.fulfill(answer(b)) })
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/workspace?p=${encodeURIComponent('C:\\code\\api')}`)
  await expect(page.getByTestId('ws-changes')).toBeVisible()
  return sent
}
const file = (page: Page, n = 0) => page.getByTestId('ws-change').nth(n).getByRole('button').first()
const partly = (page: Page) => page.getByTestId('parts-partly')

test('every hunk of a modified file offers Commit only this', async ({ page }) => {
  await open(page)
  await file(page).click()
  await expect(page.getByTestId('hunk-commit')).toHaveCount(2)
  await expect(page.getByTestId('hunk-commit').first()).toHaveText('Commit only this')
  await expect(partly(page)).toHaveCount(0)
})

test('choosing a hunk marks it, ticks the file and shows how much of the file goes in', async ({ page }) => {
  await open(page)
  await page.getByTestId('ws-tick').first().uncheck()
  await file(page).click()
  await page.getByTestId('hunk-commit').nth(1).click()
  await expect(page.getByTestId('hunk-included')).toHaveText('In the commit')
  await expect(page.getByTestId('hunk-commit')).toHaveCount(1)
  await expect(page.getByTestId('ws-tick').first()).toBeChecked()
  await expect(partly(page)).toHaveText('partly: 2 of 7 changed lines')
  await expect(page.getByTestId('commit-parts-note')).toHaveText('1 file is committed in parts. The rest of its changes stay in your folder.')
})

test('Leave out takes the hunk back out', async ({ page }) => {
  await open(page)
  await file(page).click()
  await page.getByTestId('hunk-commit').first().click()
  await expect(partly(page)).toHaveText('partly: 5 of 7 changed lines')
  await page.getByTestId('hunk-commit-undo').click()
  await expect(partly(page)).toHaveCount(0)
  await expect(page.getByTestId('hunk-commit')).toHaveCount(2)
  await expect(page.getByTestId('commit-parts-note')).toHaveCount(0)
})

test('chosen lines can be committed alone and are counted', async ({ page }) => {
  await open(page)
  await file(page).click()
  await page.getByTestId('diff-pick').nth(0).check() // -two
  await page.getByTestId('diff-pick').nth(2).check() // +TWO
  await expect(page.getByTestId('hunk-commit-lines')).toHaveText('Commit only these 2 lines')
  await page.getByTestId('hunk-commit-lines').click()
  await expect(page.getByTestId('hunk-included')).toHaveText('In the commit (2/5)')
  await expect(partly(page)).toHaveText('partly: 2 of 7 changed lines')
  await expect(page.getByTestId('diff-pick').nth(0)).not.toBeChecked() // the boxes are free again
  await page.getByTestId('diff-pick').nth(0).check()
  await expect(page.getByTestId('hunk-revert-lines')).toHaveCount(1)
})

test('one chosen line says "this line"', async ({ page }) => {
  await open(page)
  await file(page).click()
  await page.getByTestId('diff-pick').nth(1).check()
  await expect(page.getByTestId('hunk-commit-lines')).toHaveText('Commit only this line')
})

test('the commit sends the hunk exactly as shown, with the lines, and the choice is cleared afterwards', async ({ page }) => {
  const sent = await open(page)
  await file(page).click()
  await page.getByTestId('diff-pick').nth(0).check()
  await page.getByTestId('diff-pick').nth(2).check()
  await page.getByTestId('hunk-commit-lines').click()
  await page.getByTestId('hunk-commit').click() // the second hunk, whole
  await page.getByTestId('commit-title').fill('part of it')
  await page.getByTestId('commit-go').click()
  await expect(page.getByTestId('commit-done')).toBeVisible()
  expect(sent).toHaveLength(1)
  expect(sent[0]!.git).toMatchObject({
    title: 'part of it', branch: 'main', operation: '',
    files: expect.arrayContaining(['src/server.go']),
    parts: [{ file: 'src/server.go', hunks: [{ body: HUNK1, lines: [1, 3] }, { body: HUNK2, lines: [] }] }],
  })
  await expect(partly(page)).toHaveCount(0)
})

test('without a choice the request has no parts at all', async ({ page }) => {
  const sent = await open(page)
  await page.getByTestId('commit-title').fill('whole')
  await page.getByTestId('commit-go').click()
  await expect(page.getByTestId('commit-done')).toBeVisible()
  expect('parts' in sent[0]!.git).toBe(false)
})

test('Use whole file drops the choice and the file goes in whole', async ({ page }) => {
  const sent = await open(page)
  await file(page).click()
  await page.getByTestId('hunk-commit').first().click()
  await page.getByTestId('parts-whole').click()
  await expect(partly(page)).toHaveCount(0)
  await expect(page.getByTestId('ws-tick').first()).toBeChecked()
  await page.getByTestId('commit-title').fill('whole')
  await page.getByTestId('commit-go').click()
  await expect(page.getByTestId('commit-done')).toBeVisible()
  expect('parts' in sent[0]!.git).toBe(false)
  expect(sent[0]!.git.files).toContain('src/server.go')
})

test('an unticked file sends no parts', async ({ page }) => {
  const sent = await open(page)
  await file(page).click()
  await page.getByTestId('hunk-commit').first().click()
  await page.getByTestId('ws-tick').nth(1).check()
  await page.getByTestId('ws-tick').first().uncheck()
  await expect(page.getByTestId('commit-parts-note')).toHaveCount(0)
  await page.getByTestId('commit-title').fill('only notes')
  await page.getByTestId('commit-go').click()
  await expect(page.getByTestId('commit-done')).toBeVisible()
  expect('parts' in sent[0]!.git).toBe(false)
  expect(sent[0]!.git.files).toEqual(['notes.txt'])
})

test('Change last commit cannot be combined with a part of a file', async ({ page }) => {
  await open(page)
  await file(page).click()
  await page.getByTestId('hunk-commit').first().click()
  await page.getByTestId('commit-title').fill('x')
  await page.getByTestId('commit-amend').check()
  await expect(page.getByTestId('commit-blocker')).toContainText('cannot be combined')
  await expect(page.getByTestId('commit-go')).toBeDisabled()
  await page.getByTestId('parts-whole').click()
  await expect(page.getByTestId('commit-go')).toBeEnabled()
})

test('when the engine says the file changed, the choice is cleared and the user is told', async ({ page }) => {
  await open(page, () => ({ json: { problem: { title: 'Git could not finish', help: 'Read the details.', details: 'src/server.go changed since it was shown, refresh and try again', fixes: [] } } }))
  await file(page).click()
  await page.getByTestId('hunk-commit').first().click()
  await page.getByTestId('commit-title').fill('x')
  await page.getByTestId('commit-go').click()
  await expect(page.getByTestId('commit-error')).toContainText('cleared because the files changed')
  await expect(partly(page)).toHaveCount(0)
})

test('another problem keeps the choice', async ({ page }) => {
  await open(page, () => ({ json: { problem: { title: 'Hook said no', help: '', details: 'pre-commit failed', fixes: [] } } }))
  await file(page).click()
  await page.getByTestId('hunk-commit').first().click()
  await page.getByTestId('commit-title').fill('x')
  await page.getByTestId('commit-go').click()
  await expect(page.getByTestId('commit-problem')).toContainText('Hook said no')
  await expect(partly(page)).toHaveText('partly: 5 of 7 changed lines')
})

test('while an operation runs there is no Commit only this', async ({ page }) => {
  await open(page, undefined, 'bisect')
  await file(page).click()
  await expect(page.getByTestId('hunk-commit')).toHaveCount(0)
})

test('a new file has no parts either', async ({ page }) => {
  await open(page)
  await file(page, 1).click()
  await expect(page.getByTestId('hunk-commit')).toHaveCount(0)
})

test('the same buttons work in the split view', async ({ page }) => {
  await open(page)
  await file(page).click()
  await page.getByTestId('diff-split').click()
  await page.getByTestId('hunk-commit').nth(1).click()
  await expect(page.getByTestId('hunk-included')).toBeVisible()
  await expect(partly(page)).toHaveText('partly: 2 of 7 changed lines')
})

test('closing the diff keeps the choice', async ({ page }) => {
  await open(page)
  await file(page).click()
  await page.getByTestId('hunk-commit').first().click()
  await page.getByTestId('diff-close').click()
  await expect(partly(page)).toHaveText('partly: 5 of 7 changed lines')
  await file(page).click()
  await expect(page.getByTestId('hunk-included')).toBeVisible()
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
const numbered = (edit: Record<number, string> = {}) => Array.from({ length: 20 }, (_, i) => edit[i + 1] ?? `line ${String(i + 1).padStart(2, '0')}`).join('\n') + '\n'

test.describe('real engine', () => {
  test.describe.configure({ mode: 'serial' })
  let dir = ''
  test.beforeAll(async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'rd-parts-')))
    dir = join(root, 'partsdemo')
    mkdirSync(dir)
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'remote', 'add', 'origin', 'https://github.com/example/partsdemo')
    git(dir, 'config', 'user.name', 'Cora Committer')
    git(dir, 'config', 'user.email', 'cora@example.com')
    writeFileSync(join(dir, 'f.txt'), numbered())
    writeFileSync(join(dir, 'g.txt'), 'g\n')
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'numbers')
    await call('scan', { folders: [root], depth: 2 })
  })
  test.afterAll(async () => { await call('remove-project', { path: dir }) })
  const go = async (page: Page) => {
    await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/workspace?p=${encodeURIComponent(dir)}`)
    await expect(page.getByTestId('ws-commits')).toBeVisible()
  }
  const row = (page: Page, name: string) => page.getByTestId('ws-change').filter({ hasText: name })

  test('one hunk of two is committed, the folder keeps both, the other change stays, and Undo works', async ({ page }) => {
    const edited = numbered({ 3: 'line 03 CHANGED', 18: 'line 18 CHANGED' })
    writeFileSync(join(dir, 'f.txt'), edited)
    writeFileSync(join(dir, 'g.txt'), 'g changed\n')
    git(dir, 'add', 'g.txt') // staged, not ticked below
    await go(page)
    await row(page, 'g.txt').getByTestId('ws-tick').uncheck()
    await row(page, 'f.txt').getByRole('button').first().click()
    await expect(page.getByTestId('hunk-commit')).toHaveCount(2)
    await page.getByTestId('hunk-commit').nth(1).click() // the second hunk: line 18
    await expect(page.getByTestId('parts-partly')).toHaveText('partly: 2 of 4 changed lines')
    await page.getByTestId('commit-title').fill('only line 18')
    await page.getByTestId('commit-go').click()
    await expect(page.getByTestId('commit-done')).toBeVisible()
    expect(git(dir, 'log', '-1', '--format=%s')).toBe('only line 18')
    const committed = git(dir, 'show', 'HEAD:f.txt')
    expect(committed).toContain('line 18 CHANGED')
    expect(committed).not.toContain('03 CHANGED')
    expect(readFileSync(join(dir, 'f.txt'), 'utf8')).toBe(edited)
    expect(git(dir, 'show', '--name-only', '--format=', 'HEAD')).toBe('f.txt')
    expect(git(dir, 'diff', '--cached', '--name-only')).toBe('g.txt')
    // the other change is still there to commit
    await expect(row(page, 'f.txt')).toBeVisible()
    await row(page, 'f.txt').getByRole('button').first().click()
    await expect(page.getByTestId('hunk-commit')).toHaveCount(1)
    await expect(page.getByTestId('ws-diff')).toContainText('03 CHANGED')
    await expect(page.getByTestId('parts-partly')).toHaveCount(0)
    // Undo brings the old state back: the commit is gone, nothing is lost
    await page.getByTestId('undo-btn').click()
    await page.getByTestId('undo-go').click()
    await expect(page.getByTestId('undo-dialog')).toHaveCount(0)
    expect(git(dir, 'log', '-1', '--format=%s')).toBe('numbers')
    expect(readFileSync(join(dir, 'f.txt'), 'utf8')).toBe(edited)
  })

  test('chosen lines of one hunk are committed alone', async ({ page }) => {
    git(dir, 'reset', '-q')
    git(dir, 'checkout', '-q', '--', '.')
    const edited = numbered({ 10: 'line 10 CHANGED', 11: 'line 11 CHANGED' })
    writeFileSync(join(dir, 'f.txt'), edited)
    await go(page)
    await row(page, 'f.txt').getByRole('button').first().click()
    await expect(page.getByTestId('hunk-commit')).toHaveCount(1)
    const boxes = page.getByTestId('diff-pick')
    await expect(boxes).toHaveCount(4) // -10 -11 +10 +11
    await boxes.nth(0).check() // -line 10
    await boxes.nth(2).check() // +line 10 CHANGED
    await page.getByTestId('hunk-commit-lines').click()
    await expect(page.getByTestId('parts-partly')).toHaveText('partly: 2 of 4 changed lines')
    await page.getByTestId('commit-title').fill('line 10 only')
    await page.getByTestId('commit-go').click()
    await expect(page.getByTestId('commit-done')).toBeVisible()
    const committed = git(dir, 'show', 'HEAD:f.txt')
    expect(committed).toContain('line 10 CHANGED')
    expect(committed).not.toContain('line 11 CHANGED')
    expect(committed).toContain('line 11\n')
    expect(readFileSync(join(dir, 'f.txt'), 'utf8')).toBe(edited)
    expect(git(dir, 'diff', '--cached', '--name-only')).toBe('')
    await row(page, 'f.txt').getByRole('button').first().click()
    await expect(page.getByTestId('ws-diff')).toContainText('line 11 CHANGED')
  })

  test('a file that changed after the choice is refused, nothing is committed, and the choice is cleared', async ({ page }) => {
    git(dir, 'checkout', '-q', '--', '.')
    writeFileSync(join(dir, 'f.txt'), numbered({ 5: 'line 05 CHANGED' }))
    await go(page)
    const before = git(dir, 'rev-parse', 'HEAD')
    await row(page, 'f.txt').getByRole('button').first().click()
    await page.getByTestId('hunk-commit').click()
    writeFileSync(join(dir, 'f.txt'), numbered({ 5: 'line 05 CHANGED AGAIN' })) // changed behind the screen's back
    await page.getByTestId('commit-title').fill('stale')
    await page.getByTestId('commit-go').click()
    await expect(page.getByTestId('commit-error')).toContainText('cleared because the files changed')
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(before)
    await expect(page.getByTestId('parts-partly')).toHaveCount(0)
  })
})
