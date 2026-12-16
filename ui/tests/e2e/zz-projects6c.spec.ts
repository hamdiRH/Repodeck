import { test, expect, type Page } from '@playwright/test'

// Patch 0065 (board: Projects). Collections and Tags column on the left, and the Recent chip.
const TOKEN = 'e2e-token-0123456789'
const MOCK = 'http://127.0.0.1:4180'
const NOW = Math.floor(Date.now() / 1000)
const proj = (name: string) => ({ path: `C:\\code\\${name}`, name, github: `bob/${name}`, ssh: false, account: '', warnings: [], missing: false })
const NAMES = ['alpha', 'beta', 'gamma', 'delta']
const P = (n: string) => `C:\\code\\${n}`
const STATE = {
  message: '', welcome: true, lang: 'en',
  profiles: [{ id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '#2D6BE0' }],
  default: 'a1', favorites: [], repos: NAMES.map(proj),
  tags: { [P('alpha')]: ['work'], [P('beta')]: ['work', 'oss'], [P('gamma')]: ['oss'] },
  collections: [{ id: 'c1', name: 'Clients', paths: [P('alpha'), P('delta')] }],
  opened: { [P('gamma')]: NOW - 3600, [P('beta')]: NOW - 86400, [P('delta')]: NOW - 90 * 86400 },
}

async function open(page: Page, calls: { path: string }[] = []) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.route('**/api/state', (r) => r.fulfill({ json: STATE }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  await page.route('**/api/project-opened', async (r) => { calls.push(r.request().postDataJSON()); await r.fulfill({ json: {} }) })
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/projects`)
  await expect(page.getByTestId('project-row').first()).toBeVisible()
}

test('the left column lists collections and tags with counts; there are no tag or collection selects any more', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('filter-tag')).toHaveCount(0)
  await expect(page.getByTestId('filter-collection')).toHaveCount(0)
  await expect(page.getByTestId('collection-pick')).toHaveText(['Clients2'])
  await expect(page.getByTestId('tag-pick')).toHaveText(['oss2', 'work2'])
})

test('choosing a tag or a collection filters the list; choosing it again clears the filter', async ({ page }) => {
  await open(page)
  await page.locator('[data-testid=tag-pick][data-tag=oss]').click()
  await expect(page.getByTestId('project-name')).toHaveText(['beta', 'gamma'])
  await page.locator('[data-testid=collection-pick][data-id=c1]').click()
  await expect(page.getByTestId('collection-delete')).toBeVisible()
  await expect(page.getByTestId('projects-nomatch')).toBeVisible()
  await page.locator('[data-testid=tag-pick][data-tag=oss]').click()
  await expect(page.getByTestId('project-name')).toHaveText(['alpha', 'delta'])
  await page.locator('[data-testid=collection-pick][data-id=c1]').click()
  await expect(page.getByTestId('project-row')).toHaveCount(4)
})

test('the Recent chip lists projects opened in the last 30 days, last opened first', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('filter-recent')).toContainText('Recent (2)')
  await page.getByTestId('filter-recent').click()
  await expect(page.getByTestId('filter-recent')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('project-name')).toHaveText(['gamma', 'beta'])
  await page.getByTestId('filter-all').click()
  await expect(page.getByTestId('project-row')).toHaveCount(4)
})

test('opening a project in the Workspace tells the engine', async ({ page }) => {
  const calls: { path: string }[] = []
  await open(page, calls)
  await page.route('**/api/work*', (r) => r.fulfill({ status: 500, json: { error: 'x' } }))
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/workspace?p=${encodeURIComponent(P('beta'))}`)
  await expect.poll(() => calls.map((c) => c.path)).toContain(P('beta'))
})

test('the column stacks above the list on a narrow window', async ({ page }) => {
  await open(page)
  await page.setViewportSize({ width: 700, height: 900 })
  const side = await page.getByTestId('projects-side').boundingBox()
  const list = await page.getByTestId('projects-list').boundingBox()
  expect(side!.y).toBeLessThan(list!.y)
  expect(Math.abs(side!.x - list!.x)).toBeLessThan(4)
})
