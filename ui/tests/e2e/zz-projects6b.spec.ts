import { test, expect, type Page } from '@playwright/test'

// Patch 0064 (board: Projects). Compact rows, pager, quick filters and the panel on the right.
const TOKEN = 'e2e-token-0123456789'
const MOCK = 'http://127.0.0.1:4180'
const proj = (name: string, o: Record<string, unknown> = {}) => ({ path: `C:\\code\\${name}`, name, github: `bob/${name}`, ssh: false, account: '', warnings: [], missing: false, ...o })
const NAMES = Array.from({ length: 15 }, (_, i) => `proj${String(i + 1).padStart(2, '0')}`)
const STATE = (extra: Record<string, unknown> = {}) => ({
  message: '', welcome: true, lang: 'en',
  profiles: [{ id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '#2D6BE0' }],
  default: 'a1', favorites: [`C:\\code\\${NAMES[3]}`], repos: NAMES.map((n) => proj(n)), ...extra,
})

async function open(page: Page, state = STATE(), opened: { body: any }[] = []) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.route('**/api/state', (r) => r.fulfill({ json: state }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: Object.fromEntries(NAMES.map((n) => [`C:\\code\\${n}`, { branch: 'main', changed: n === 'proj02' ? 3 : 0, ahead: 0, behind: 0, upstream: true, error: false }])) } }))
  await page.route('**/api/open', async (r) => { opened.push({ body: r.request().postDataJSON() }); await r.fulfill({ json: {} }) })
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/projects`)
  await expect(page.getByTestId('project-row').first()).toBeVisible()
  return opened
}

test('rows are compact: a coloured square, the name, the branch and a status pill; the first project is shown in the panel', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('project-row')).toHaveCount(12)
  const first = page.getByTestId('project-row').first()
  await expect(first.locator('.ptile')).toHaveText('P')
  const h = await first.evaluate((el) => el.getBoundingClientRect().height)
  expect(h).toBeLessThan(64)
  // The favourite (proj04) is listed first, and it is the one in the panel until another is chosen.
  await expect(first.getByTestId('project-name')).toHaveText('proj04')
  await expect(page.getByTestId('panel-name')).toHaveText('proj04')
  await expect(first).toHaveAttribute('data-selected', 'true')
})

test('clicking a row shows that project in the panel, with its status, branch and remote', async ({ page }) => {
  await open(page)
  await page.getByTestId('project-row').filter({ hasText: 'proj02' }).getByTestId('project-select').click()
  await expect(page.getByTestId('panel-name')).toHaveText('proj02')
  await expect(page.getByTestId('panel-status')).toHaveText('3 changed')
  await expect(page.getByTestId('project-panel')).toContainText('bob/proj02')
  await expect(page.getByTestId('project-panel')).toContainText('main')
})

test('the pager shows 12 per page, says which ones, and a filter goes back to page 1', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('projects-range')).toHaveText('Showing 1 to 12 of 15 projects')
  await page.getByTestId('projects-page').filter({ hasText: '2' }).click()
  await expect(page.getByTestId('project-row')).toHaveCount(3)
  await expect(page.getByTestId('projects-range')).toHaveText('Showing 13 to 15 of 15 projects')
  await page.getByTestId('projects-search').fill('proj1')
  await expect(page.getByTestId('project-row')).toHaveCount(6)
  await expect(page.getByTestId('projects-pager')).toHaveCount(0) // one page: no pager
})

test('the quick filters count the projects, and Favourites shows only the starred ones', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('filter-all')).toHaveText('All (15)')
  await expect(page.getByTestId('filter-favorites')).toHaveText('Favourites (1)')
  await page.getByTestId('filter-favorites').click()
  await expect(page.getByTestId('filter-favorites')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('project-name')).toHaveText(['proj04'])
  await page.getByTestId('filter-all').click()
  await expect(page.getByTestId('project-row')).toHaveCount(12)
})

test('quick actions open VS Code, Explorer and GitHub for the chosen project; no GitHub button without a remote', async ({ page }) => {
  const opened = await open(page, STATE({ repos: [proj('proj01'), proj('local', { github: '' })], favorites: [] }))
  await page.getByTestId('project-row').filter({ hasText: 'proj01' }).getByTestId('project-select').click() // 'local' comes first in the list
  await page.getByTestId('panel-code').click()
  await page.getByTestId('panel-explorer').click()
  await page.getByTestId('panel-github').click()
  await expect.poll(() => opened.length).toBe(3)
  expect(opened.map((o) => o.body)).toEqual([
    { path: 'C:\\code\\proj01', app: 'code' }, { path: 'C:\\code\\proj01', app: 'explorer' }, { path: 'C:\\code\\proj01', app: 'github' },
  ])
  await page.getByTestId('project-row').filter({ hasText: 'local' }).getByTestId('project-select').click()
  await expect(page.getByTestId('panel-github')).toHaveCount(0)
})

test('a failed quick action says why in the panel', async ({ page }) => {
  await open(page, STATE({ repos: [proj('proj01')], favorites: [] }))
  await page.unroute('**/api/open')
  await page.route('**/api/open', (r) => r.fulfill({ status: 400, json: { error: 'VS Code is not installed' } }))
  await page.getByTestId('panel-code').click()
  await expect(page.getByTestId('panel-problem')).toContainText('VS Code is not installed')
})

test('the panel is on the right of the list on a wide window, and under it on a narrow one', async ({ page }) => {
  await open(page)
  const list = await page.getByTestId('projects-list').boundingBox()
  const panel = await page.getByTestId('project-panel').boundingBox()
  expect(panel!.x).toBeGreaterThan(list!.x + list!.width - 2)
  await page.setViewportSize({ width: 900, height: 900 })
  const list2 = await page.getByTestId('projects-list').boundingBox()
  const panel2 = await page.getByTestId('project-panel').boundingBox()
  expect(panel2!.y).toBeGreaterThan(list2!.y + list2!.height - 2)
})

test('in Arabic the panel sits on the left of the list', async ({ page }) => {
  await open(page, STATE({ lang: 'ar' }))
  const list = await page.getByTestId('projects-list').boundingBox()
  const panel = await page.getByTestId('project-panel').boundingBox()
  expect(panel!.x + panel!.width).toBeLessThan(list!.x + 2)
})
