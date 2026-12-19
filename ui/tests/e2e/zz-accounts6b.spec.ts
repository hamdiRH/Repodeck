import { test, expect, type Page } from '@playwright/test'

// Patch 0066 (board: Accounts). Stat cards, filter chips, compact rows with a checklist, dashed add card, detail panel.
const TOKEN = 'e2e-token-0123456789'
const MOCK = 'http://127.0.0.1:4180'
const PROFILES = [
  { id: 'a1', label: 'Personal', username: 'bob', name: 'Bob R.', email: 'b@x.dev', sshKey: 'C:\\k1', color: '#2D6BE0' },
  { id: 'a2', label: 'Work', username: 'bob-work', name: 'Bob', email: 'b@w.dev', sshKey: '', color: '' },
  { id: 'a3', label: 'Old', username: 'bob-old', name: '', email: '', sshKey: '', color: '' },
]
const REPOS = [
  { path: 'C:\\a', name: 'a', github: 'bob/a', account: 'a1' }, { path: 'C:\\b', name: 'b', github: 'bob/b', account: 'a1' },
  { path: 'C:\\c', name: 'c', github: 'bob/c', account: 'a2' }, { path: 'C:\\d', name: 'd', github: 'bob/d', account: '' },
]

async function open(page: Page, width = 1440, lang = 'en') {
  await page.setViewportSize({ width, height: 900 })
  await page.route('**/api/state', (r) => r.fulfill({ json: { message: '', welcome: true, lang, profiles: PROFILES, default: 'a1', repos: REPOS } }))
  // a1 and a2 have a saved login, a2 also the GitHub CLI; a3 has none. a1's login works, a2's has expired.
  await page.route('**/api/status', (r) => r.fulfill({ json: { gcm: ['bob', 'bob-work'], gcmAvailable: true, ghInstalled: true, gh: { 'bob-work': true } } }))
  await page.route('**/api/verify', async (r) => {
    const b = r.request().postDataJSON() as { id: string }
    if (b.id === 'a2') await r.fulfill({ status: 400, json: { error: 'the saved login has expired, sign out and sign in again' } })
    else await r.fulfill({ json: { message: 'ok' } })
  })
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/accounts`)
  await expect(page.getByTestId('account-row')).toHaveCount(3)
  await expect(page.getByTestId('stat-connected-d')).not.toHaveText('Checking')
}

test('four stat cards: accounts, connected fully, SSH keys and projects', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('stat-accounts-n')).toHaveText('3')
  await expect(page.getByTestId('stat-accounts')).toContainText('Default: Personal')
  // a1 is fine; a2 expired (bad); a3 has no login at all (warning)
  await expect(page.getByTestId('stat-connected-n')).toHaveText('1 of 3')
  await expect(page.getByTestId('stat-connected-d')).toHaveText('2 accounts need attention')
  await expect(page.getByTestId('stat-connected')).toHaveClass(/attn/)
  await expect(page.getByTestId('stat-ssh-n')).toHaveText('1')
  await expect(page.getByTestId('stat-ssh')).toContainText('2 accounts without a key')
  await expect(page.getByTestId('stat-projects-n')).toHaveText('4')
})

test('chips split the list into active and inactive accounts', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('accounts-chip-all')).toHaveText('All (3)')
  await expect(page.getByTestId('accounts-chip-active')).toHaveText('Active (1)')
  await expect(page.getByTestId('accounts-chip-inactive')).toHaveText('Inactive (2)')
  await page.getByTestId('accounts-chip-inactive').click()
  await expect(page.getByTestId('account-row')).toHaveCount(2)
  await expect(page.getByTestId('account-row').first()).toContainText('Work')
  await page.getByTestId('accounts-chip-active').click()
  await expect(page.getByTestId('account-row')).toHaveCount(1)
  await expect(page.getByTestId('account-row')).toContainText('Personal')
  await page.getByTestId('accounts-chip-all').click()
  await expect(page.getByTestId('account-row')).toHaveCount(3)
})

test('each row has a three-line checklist and the number of projects', async ({ page }) => {
  await open(page)
  const a1 = page.locator('[data-testid=account-row][data-account=a1]')
  await expect(a1.getByTestId('account-https')).toHaveAttribute('data-mark', 'ok')
  await expect(a1.getByTestId('account-gh')).toHaveAttribute('data-mark', 'off')
  await expect(a1.getByTestId('account-ssh')).toHaveText('SSH key')
  await expect(a1.getByTestId('account-projects')).toHaveText('2 projects')
  const a2 = page.locator('[data-testid=account-row][data-account=a2]')
  await expect(a2.getByTestId('account-https')).toHaveAttribute('data-mark', 'bad')
  await expect(a2.getByTestId('account-gh')).toHaveAttribute('data-mark', 'ok')
  await expect(a2.getByTestId('account-ssh')).toHaveText('No SSH key')
  const h = await a1.evaluate((el) => el.getBoundingClientRect().height)
  expect(h).toBeLessThan(110)
})

test('the panel shows the chosen account: methods, commit identity and numbers', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('panel-label')).toHaveText('Personal') // the default is shown first
  await expect(page.getByTestId('panel-default')).toBeVisible()
  await expect(page.getByTestId('tile-https')).toHaveAttribute('data-mark', 'ok')
  await expect(page.getByTestId('tile-ssh')).toHaveAttribute('data-mark', 'ok')
  await expect(page.getByTestId('panel-name')).toHaveText('Bob R.')
  await expect(page.getByTestId('panel-email')).toHaveText('b@x.dev')
  await expect(page.getByTestId('panel-projects')).toHaveText('2')
  await page.locator('[data-testid=account-row][data-account=a3]').getByTestId('account-select').click()
  await expect(page.getByTestId('panel-label')).toHaveText('Old')
  await expect(page.getByTestId('panel-default')).toHaveCount(0)
  await expect(page.getByTestId('panel-name')).toHaveText('Not set')
  await expect(page.getByTestId('tile-https')).toHaveAttribute('data-mark', 'off')
  await expect(page.locator('[data-testid=account-row][data-account=a3]')).toHaveAttribute('data-selected', 'true')
})

test('the dashed card at the end opens the Add account window', async ({ page }) => {
  await open(page)
  await page.getByTestId('add-another').click()
  await expect(page.getByTestId('add-dialog')).toBeVisible()
})

test('the panel sits on the right on a wide window and under the list on a narrow one', async ({ page }) => {
  await open(page)
  const list = await page.getByTestId('accounts-list').boundingBox()
  const panel = await page.getByTestId('account-panel').boundingBox()
  expect(panel!.x).toBeGreaterThan(list!.x + list!.width - 4)
  await page.setViewportSize({ width: 900, height: 900 })
  const p2 = await page.getByTestId('account-panel').boundingBox()
  const l2 = await page.getByTestId('accounts-list').boundingBox()
  expect(p2!.y).toBeGreaterThan(l2!.y)
})

test('in Arabic the panel sits on the left of the list and the texts are Arabic', async ({ page }) => {
  await open(page, 1440, 'ar')
  const list = await page.getByTestId('accounts-list').boundingBox()
  const panel = await page.getByTestId('account-panel').boundingBox()
  expect(panel!.x + panel!.width).toBeLessThan(list!.x + 2)
  await expect(page.getByTestId('accounts-chip-all')).toContainText('الكل')
})
