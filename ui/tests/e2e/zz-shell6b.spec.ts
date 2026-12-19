import { test, expect } from '@playwright/test'

// Patch 0063 (board: shell, Accounts, Projects). Sidebar bottom, buttons 34 px, styled drop-downs.
const TOKEN = 'e2e-token-0123456789'
const MOCK = 'http://127.0.0.1:4180'
const STATE = {
  message: '', welcome: true, lang: 'en',
  profiles: [{ id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '#2D6BE0' }],
  default: 'a1', favorites: [],
  repos: [{ path: 'C:\\code\\api', name: 'api', github: 'bob/api', ssh: false, account: '', warnings: [], missing: false, tags: [] }],
}

async function open(page: import('@playwright/test').Page, route: string) {
  await page.route('**/api/state', (r) => r.fulfill({ json: STATE }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  await page.route('**/api/status', (r) => r.fulfill({ json: { gcmAvailable: true, gcm: ['bob'], ghInstalled: false, gh: {} } }))
  await page.route('**/api/verify', (r) => r.fulfill({ json: {} }))
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/${route}`)
}

test('the bottom of the sidebar reads: engine, theme pill, then the account card', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, 'projects')
  const engine = page.getByTestId('engine-status'), theme = page.getByTestId('theme-toggle'), acct = page.getByTestId('side-account')
  await expect(acct).toBeVisible()
  const [e, t, a] = [await engine.boundingBox(), await theme.boundingBox(), await acct.boundingBox()]
  expect(e!.y).toBeLessThan(t!.y)
  expect(t!.y).toBeLessThan(a!.y)
  const card = await acct.evaluate((el) => { const s = getComputedStyle(el); return { border: s.borderTopWidth, radius: s.borderTopLeftRadius } })
  expect(card).toEqual({ border: '1px', radius: '12px' })
})

test('the theme switch is a pill that names the theme, and it still flips the theme', async ({ page }) => {
  await open(page, 'projects')
  const pill = page.getByTestId('theme-name')
  await expect(pill).toHaveText('Dark')
  await page.getByTestId('theme-toggle').click()
  await expect(pill).toHaveText('Light')
  await expect(page.getByTestId('theme-toggle')).toHaveAttribute('aria-checked', 'true')
  await page.getByTestId('sidebar-toggle').click()
  await expect(page.getByTestId('theme-name')).toHaveCount(0) // the narrow sidebar keeps only the icon
})

test('buttons are 34 px high like the boards', async ({ page }) => {
  await open(page, 'accounts')
  const h = await page.locator('.btn-primary').first().evaluate((el) => el.getBoundingClientRect().height)
  expect(h).toBe(34)
})

test('drop-downs are styled (own arrow, 34 px), not the browser box', async ({ page }) => {
  await open(page, 'projects')
  const sel = page.locator('select').first()
  await expect(sel).toBeVisible()
  const s = await sel.evaluate((el) => { const c = getComputedStyle(el); return { appearance: c.appearance, h: el.getBoundingClientRect().height, img: c.backgroundImage, radius: c.borderTopLeftRadius } })
  expect(s.appearance).toBe('none')
  expect(s.h).toBe(34)
  expect(s.img).toContain('svg')
  expect(s.radius).toBe('10px')
})

test('in Arabic the arrow of a drop-down sits on the left', async ({ page }) => {
  await page.route('**/api/state', (r) => r.fulfill({ json: { ...STATE, lang: 'ar' } }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  await page.route('**/api/status', (r) => r.fulfill({ json: { gcmAvailable: true, gcm: ['bob'], ghInstalled: false, gh: {} } }))
  await page.route('**/api/verify', (r) => r.fulfill({ json: {} }))
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/projects`)
  const sel = page.locator('select').first()
  await expect(sel).toBeVisible()
  expect(await sel.evaluate((el) => getComputedStyle(el).backgroundPositionX)).toContain('11px')
  expect(await sel.evaluate((el) => getComputedStyle(el).paddingLeft)).toBe('30px')
})
