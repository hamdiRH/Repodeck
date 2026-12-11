import { test, expect, type Page } from '@playwright/test'

// The diff of a file opens in the middle of the workspace, where the history was. Answers are given by the test (port 4180).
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
const view = () => ({
  view: {
    branch: 'main', upstream: '', head: H, ahead: 0, behind: 0, operation: '', width: 1, more: false, refs: [], stashes: [], undo: null,
    changes: [{ path: 'src/server.go', orig: '', code: 'M' }, { path: 'logo.png', orig: '', code: 'M' }],
    commits: [{ hash: H, parents: [], author: 'bob', email: 'b@x.dev', date: new Date().toISOString(), refs: [], subject: 'First', col: 0, lines: [] }],
  },
})
async function open(page: Page, answer: (b: Record<string, any>) => { status?: number; json: unknown } = () => ({ json: { diff: DIFF } })) {
  const asked: Record<string, any>[] = []
  await page.route('**/api/state', (r) => r.fulfill({ json: STATE }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  await page.route('**/api/git-view', (r) => r.fulfill({ json: view() }))
  await page.route('**/api/git-info', (r) => r.fulfill({ json: { info: { hash: H, author: 'bob', date: new Date().toISOString(), message: 'First', files: [{ path: 'src/server.go', orig: '', code: 'M' }] } } }))
  await page.route('**/api/git-diff', (r) => { const b = r.request().postDataJSON(); asked.push(b); return r.fulfill(answer(b)) })
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/workspace?p=${encodeURIComponent('C:\\code\\api')}`)
  await expect(page.getByTestId('ws-changes')).toBeVisible()
  return asked
}
const file = (page: Page, n = 0) => page.getByTestId('ws-change').nth(n).locator('.ws-file')

test('a file opens its diff in the middle, in place of the history, and Close brings the history back', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('ws-commits')).toBeVisible()
  await file(page).click()
  await expect(page.getByTestId('ws-diffmain')).toBeVisible()
  await expect(page.getByTestId('ws-commits')).toHaveCount(0)
  await expect(page.getByTestId('diff-file')).toHaveText('src/server.go')
  await expect(page.getByTestId('ws-diff')).toContainText('THREE B')
  // the right panel keeps the file list and marks the open file
  await expect(page.getByTestId('ws-change').first()).toHaveClass(/on/)
  await page.getByTestId('diff-close').click()
  await expect(page.getByTestId('ws-diffmain')).toHaveCount(0)
  await expect(page.getByTestId('ws-commits')).toBeVisible()
})

test('Escape closes it, and clicking the open file again closes it too', async ({ page }) => {
  await open(page)
  await file(page).click()
  await expect(page.getByTestId('ws-diffmain')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('ws-diffmain')).toHaveCount(0)
  await file(page).click()
  await expect(page.getByTestId('ws-diffmain')).toBeVisible()
  await file(page).click()
  await expect(page.getByTestId('ws-diffmain')).toHaveCount(0)
})

test('the unified view shows both line numbers and colours', async ({ page }) => {
  await open(page)
  await file(page).click()
  await expect(page.getByTestId('ws-diff')).toHaveAttribute('data-mode', 'unified')
  await expect(page.locator('.dr.dl.add')).toHaveCount(4)
  await expect(page.locator('.dr.dl.del')).toHaveCount(3)
  await expect(page.locator('.dr.dl.hunk')).toHaveCount(2)
  const second = page.locator('.dr.dl.del').first()
  await expect(second.locator('.dn').nth(0)).toHaveText('2')
  await expect(page.locator('.dr.dl.add').first().locator('.dn').nth(1)).toHaveText('2')
})

test('the split view puts removed lines beside added lines, and the choice is remembered', async ({ page }) => {
  await open(page)
  await file(page).click()
  await page.getByTestId('diff-split').click()
  await expect(page.getByTestId('diff-split')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('ws-diff')).toHaveAttribute('data-mode', 'split')
  const first = page.locator('.dr.two').filter({ hasText: 'TWO' }).first()
  await expect(first.locator('.dc').nth(0)).toContainText('two')
  await expect(first.locator('.dc').nth(1)).toContainText('TWO')
  await expect(page.locator('.dr.two .dc.empty')).toHaveCount(1) // THREE B has nothing beside it
  await page.reload()
  await file(page).click()
  await expect(page.getByTestId('ws-diff')).toHaveAttribute('data-mode', 'split')
  await page.getByTestId('diff-unified').click()
  await expect(page.getByTestId('ws-diff')).toHaveAttribute('data-mode', 'unified')
})

test('Next and Previous change walk through the blocks and stop at the ends', async ({ page }) => {
  await open(page)
  await file(page).click()
  await expect(page.getByTestId('diff-count')).toHaveText('Change 0 of 2')
  await page.getByTestId('diff-next').click()
  await expect(page.getByTestId('diff-count')).toHaveText('Change 1 of 2')
  await expect(page.locator('.dr.now')).toHaveCount(1)
  await page.getByTestId('diff-next').click()
  await expect(page.getByTestId('diff-count')).toHaveText('Change 2 of 2')
  await page.getByTestId('diff-next').click()
  await expect(page.getByTestId('diff-count')).toHaveText('Change 2 of 2')
  await page.getByTestId('diff-prev').click()
  await expect(page.getByTestId('diff-count')).toHaveText('Change 1 of 2')
  await page.getByTestId('diff-split').click()
  await expect(page.getByTestId('diff-count')).toHaveText('Change 0 of 2') // the numbering starts again in the other view
})

test('a binary file and an empty change say so, and the tools are off', async ({ page }) => {
  await open(page, (b) => ({ json: { diff: b.git.file === 'logo.png' ? 'diff --git a/logo.png b/logo.png\nBinary files a/logo.png and b/logo.png differ\n' : '' } }))
  await file(page, 1).click()
  await expect(page.getByTestId('diff-binary')).toBeVisible()
  await expect(page.getByTestId('diff-next')).toBeDisabled()
  await expect(page.getByTestId('diff-count')).toHaveText('No changes')
  await file(page, 0).click()
  await expect(page.getByTestId('diff-empty')).toBeVisible()
})

test('an error is shown with a way out, and the commit view opens the diff of that commit', async ({ page }) => {
  const asked = await open(page, (b) => (b.git.hash ? { json: { diff: DIFF } } : { status: 500, json: { error: 'cannot read the file' } }))
  await file(page).click()
  await expect(page.getByTestId('ws-diff-error')).toContainText('cannot read the file')
  await page.getByTestId('diff-close').click()
  await page.getByTestId('ws-commit').first().getByRole('button').click()
  await expect(page.getByTestId('ws-commit-panel')).toBeVisible()
  await file(page).click()
  await expect(page.getByTestId('ws-diff')).toContainText('THREE B')
  expect(asked.at(-1)).toMatchObject({ git: { hash: H, file: 'src/server.go' } })
  await expect(page.getByTestId('diff-file')).toBeVisible()
  // choosing another commit (Back) closes the diff
  await page.getByTestId('ws-back').click()
  await expect(page.getByTestId('ws-diffmain')).toHaveCount(0)
})
