import { test, expect, type Page } from '@playwright/test'

// The left column: folding sections, click to find in the history, double click to switch, and pull requests.
// Answers are given by the test (port 4180), so nothing here needs GitHub.
const TOKEN = 'e2e-token-0123456789'
const MOCK = 'http://127.0.0.1:4180'
const STATE = {
  message: '',
  profiles: [{ id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '' }],
  default: 'a1',
  repos: [{ path: 'C:\\code\\api', name: 'api', github: 'bob/api', ssh: false, account: '', warnings: [], missing: false }],
}
const hash = (n: number) => n.toString(16).padStart(40, '0')
const commits = Array.from({ length: 80 }, (_, i) => ({
  hash: hash(i + 1), parents: i < 79 ? [hash(i + 2)] : [], author: 'bob', email: 'b@x.dev', date: new Date().toISOString(),
  refs: i === 0 ? ['HEAD -> refs/heads/main'] : [], subject: `Commit ${i + 1}`, col: 0, lines: [],
}))
const ref = (name: string, kind: string, at: number, extra: Record<string, unknown> = {}) => ({ full: kind === 'local' ? `refs/heads/${name}` : kind === 'remote' ? `refs/remotes/${name}` : `refs/tags/${name}`, name, kind, current: false, track: '', hash: at > 0 ? hash(at) : 'f'.repeat(40), ...extra })
const view = (over: Record<string, unknown> = {}) => ({
  view: {
    branch: 'main', upstream: 'origin/main', head: hash(1), ahead: 0, behind: 0, operation: '', width: 1, more: false,
    refs: [ref('main', 'local', 1, { current: true }), ref('dev', 'local', 2), ref('old', 'local', 70), ref('lost', 'local', 0), ref('origin/main', 'remote', 1), ref('origin/feature/login', 'remote', 40), ref('v1.0', 'tag', 60)],
    stashes: [], changes: [], commits, ...over,
  },
})
const PULLS = { pulls: [
  { number: 7, title: 'Add login page', branch: 'feature/login', author: 'amy', draft: false, url: 'https://github.com/bob/api/pull/7' },
  { number: 9, title: 'Fix typo in docs', branch: 'docs', author: 'bob', draft: true, url: 'https://github.com/bob/api/pull/9' },
], note: '' }

async function open(page: Page, pulls: Record<string, unknown> = PULLS) {
  const sent: { branch: Record<string, any>[]; open: Record<string, any>[]; query: Record<string, any>[] } = { branch: [], open: [], query: [] }
  await page.route('**/api/state', (r) => r.fulfill({ json: STATE }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  await page.route('**/api/git-view', (r) => r.fulfill({ json: view() }))
  await page.route('**/api/git-query', (r) => { const b = r.request().postDataJSON(); sent.query.push(b); return r.fulfill({ json: b.git?.op === 'pulls' ? pulls : {} }) })
  await page.route('**/api/git-branch', (r) => { sent.branch.push(r.request().postDataJSON()); return r.fulfill({ json: { message: 'Done' } }) })
  await page.route('**/api/open', (r) => { sent.open.push(r.request().postDataJSON()); return r.fulfill({ json: {} }) })
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/workspace?p=${encodeURIComponent('C:\\code\\api')}`)
  await expect(page.getByTestId('ws-local')).toBeVisible()
  return sent
}
const pickRef = (page: Page, name: string) => page.getByTestId('ws-ref-pick').filter({ hasText: new RegExp(`^${name}`) }).first()

test('each section folds and unfolds with its header, and the choice is remembered', async ({ page }) => {
  await open(page)
  const fold = page.getByTestId('sec-tags-fold')
  await expect(fold).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByTestId('ws-tag-ref')).toHaveCount(1)
  await fold.click()
  await expect(fold).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByTestId('ws-tag-ref')).toHaveCount(0)
  await expect(page.getByTestId('ws-ref')).toHaveCount(4) // the other sections stay open
  await page.reload()
  await expect(page.getByTestId('sec-tags-fold')).toHaveAttribute('aria-expanded', 'false')
  await page.getByTestId('sec-tags-fold').click()
  await expect(page.getByTestId('ws-tag-ref')).toHaveCount(1)
})

test('headers show a count, and the filter shows matches even inside a folded section', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('sec-local-fold')).toContainText('Local branches (4)')
  await expect(page.getByTestId('sec-remote-fold')).toContainText('Remote (2)')
  await expect(page.getByTestId('sec-tags-fold')).toContainText('Tags (1)')
  await page.getByTestId('sec-tags-fold').click()
  await page.getByTestId('ws-filter').fill('v1')
  await expect(page.getByTestId('ws-tag-ref')).toHaveCount(1)
  await expect(page.getByTestId('sec-tags-fold')).toContainText('Tags (1)')
  await page.getByTestId('ws-filter').fill('')
  await expect(page.getByTestId('ws-tag-ref')).toHaveCount(0)
})

test('one click on a branch finds its commit in the history and selects it', async ({ page }) => {
  await open(page)
  await pickRef(page, 'old').click()
  const target = page.locator(`[data-testid="ws-commit"][data-hash="${hash(70)}"]`)
  await expect(target).toBeVisible()
  await expect(target.locator('.ws-commit-btn')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('branch-actions')).toContainText('old')
  await expect(page.getByTestId('jump-far')).toHaveCount(0)
  // remote branches and tags jump too
  await page.getByTestId('ws-remote-ref').filter({ hasText: 'origin/feature/login' }).getByTestId('ws-ref-pick').click()
  await expect(page.locator(`[data-testid="ws-commit"][data-hash="${hash(40)}"] .ws-commit-btn`)).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('ws-tag-ref').getByTestId('ws-ref-pick').click()
  await expect(page.locator(`[data-testid="ws-commit"][data-hash="${hash(60)}"] .ws-commit-btn`)).toHaveAttribute('aria-pressed', 'true')
})

test('a branch whose commit is not loaded says so instead of doing nothing', async ({ page }) => {
  await open(page)
  await pickRef(page, 'lost').click()
  await expect(page.getByTestId('jump-far')).toContainText('lost is further back')
  await pickRef(page, 'dev').click()
  await expect(page.getByTestId('jump-far')).toHaveCount(0)
})

test('double click switches to a branch, but not to the one you are on', async ({ page }) => {
  const sent = await open(page)
  await pickRef(page, 'dev').dblclick()
  await expect.poll(() => sent.branch.length).toBe(1)
  expect(sent.branch[0]?.git).toMatchObject({ op: 'checkout', ref: 'refs/heads/dev', branch: 'main' })
  await page.getByTestId('ws-head-mark').locator('..').dblclick()
  await page.waitForTimeout(300)
  expect(sent.branch.length).toBe(1)
})

test('pull requests are listed with number, title and a draft mark, and can be filtered', async ({ page }) => {
  const sent = await open(page)
  await expect(page.getByTestId('sec-pulls-fold')).toContainText('Pull requests (2)')
  await expect(page.getByTestId('ws-pull')).toHaveCount(2)
  await expect(page.getByTestId('ws-pull').first()).toContainText('#7')
  await expect(page.getByTestId('ws-pull').first()).toContainText('Add login page')
  await expect(page.getByTestId('ws-pull-draft')).toHaveCount(1)
  expect(sent.query.some((q) => q.git?.op === 'pulls')).toBe(true)
  await page.getByTestId('ws-filter').fill('amy')
  await expect(page.getByTestId('ws-pull')).toHaveCount(1)
  await expect(page.getByTestId('sec-pulls-fold')).toContainText('Pull requests (1)')
})

test('a pull request finds its branch in the history and opens its page on GitHub', async ({ page }) => {
  const sent = await open(page)
  await page.getByTestId('ws-pull-pick').first().click()
  await expect(page.locator(`[data-testid="ws-commit"][data-hash="${hash(40)}"] .ws-commit-btn`)).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('pull-open').first().click()
  await expect.poll(() => sent.open.length).toBe(1)
  expect(sent.open[0]).toMatchObject({ path: 'C:\\code\\api', app: 'pull', url: 'https://github.com/bob/api/pull/7' })
  await page.getByTestId('ws-pull-pick').nth(1).dblclick()
  await expect.poll(() => sent.open.length).toBe(2)
  expect(sent.open[1]?.url).toBe('https://github.com/bob/api/pull/9')
})

test('when pull requests cannot be listed the column says why, and an empty list says so', async ({ page }) => {
  await open(page, { pulls: [], note: 'no-gh' })
  await expect(page.getByTestId('pulls-note')).toContainText('GitHub CLI is not installed')
  await expect(page.getByTestId('ws-pull')).toHaveCount(0)
  await expect(page.getByTestId('pulls-none')).toHaveCount(0)
})

test('with no open pull requests the section says so, there is no chip, and a folded section still shares one GitHub call with the chip', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('repodeck-sections', '{"pulls":false}') } catch { /* blocked */ } })
  const sent = await open(page, { pulls: [], note: '' })
  await page.waitForTimeout(300)
  expect(sent.query.filter((q) => q.git?.op === 'pulls').length).toBe(1)
  await expect(page.getByTestId('ws-pulls-chip')).toHaveCount(0)
  await page.getByTestId('sec-pulls-fold').click()
  await expect(page.getByTestId('pulls-none')).toBeVisible()
  expect(sent.query.filter((q) => q.git?.op === 'pulls').length).toBe(1) // opening the section does not ask again
})

test('the top bar chip counts the open pull requests, and a click opens and shows the Pull requests section', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('repodeck-sections', '{"pulls":false}') } catch { /* blocked */ } })
  const sent = await open(page)
  const chip = page.getByTestId('ws-pulls-chip')
  await expect(chip).toHaveText('2 open pull requests')
  await expect(chip).toHaveAttribute('title', '1 of them are drafts. Show the list.')
  await expect(page.getByTestId('ws-pull')).toHaveCount(0) // the section is folded
  await chip.click()
  await expect(page.getByTestId('ws-pull')).toHaveCount(2)
  expect(sent.query.filter((q) => q.git?.op === 'pulls').length).toBe(1)
})

test('the chip says "1 open pull request" for one', async ({ page }) => {
  await open(page, { pulls: [PULLS.pulls[0]], note: '' })
  await expect(page.getByTestId('ws-pulls-chip')).toHaveText('1 open pull request')
  await expect(page.getByTestId('ws-pulls-chip')).toHaveAttribute('title', 'Show the open pull requests of this project')
})

test('no chip when the GitHub CLI is missing', async ({ page }) => {
  await open(page, { pulls: [], note: 'no-gh' })
  await expect(page.getByTestId('pulls-note')).toBeVisible()
  await expect(page.getByTestId('ws-pulls-chip')).toHaveCount(0)
})
