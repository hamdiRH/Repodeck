import { test, expect, type Page } from '@playwright/test'

const ENGINE = 'http://127.0.0.1:4180'
const TOKEN = 'e2e-token-0123456789'

// The list is shown from a state answer in the engine's real shape. The engine under test stays untouched
// so other tests can run beside these ones; adding accounts for real is tested with the add flow.
async function withState(page: Page, state: Record<string, unknown>) {
  await page.route('**/api/state', (r) => r.fulfill({ json: { message: '', ...state } }))
  await page.route('**/api/status', (r) => r.fulfill({ json: { gcm: [], gcmAvailable: true, gh: {} } }))
  await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/accounts`)
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-state', 'connected')
}

test('a fresh engine shows the empty state with an Add button', async ({ page }) => {
  await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/accounts`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Accounts')
  await expect(page.getByTestId('accounts-empty')).toContainText('No GitHub account yet')
  await expect(page.getByTestId('accounts-empty')).toContainText('never saved by Repodeck')
  await expect(page.getByTestId('add-account')).toBeEnabled()
  await expect(page.getByTestId('accounts-list')).toHaveCount(0)
})

test('accounts are listed with the default first, its badge, key and project count', async ({ page }) => {
  await withState(page, {
    profiles: [
      { id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'bob@example.com', sshKey: '', color: '#7c3aed' },
      { id: 'a2', label: 'Work', username: 'bob-work', name: '', email: '', sshKey: 'C:\\k', color: '' },
    ],
    repos: [{ path: 'C:\\a', name: 'a', account: 'a2' }, { path: 'C:\\b', name: 'b', account: 'a2' }],
    default: 'a2',
  })
  const rows = page.getByTestId('account-row')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('Work')
  await expect(rows.nth(0).getByTestId('default-badge')).toHaveText('Default')
  await expect(rows.nth(0).getByTestId('account-projects')).toHaveText('2 projects')
  await expect(rows.nth(0).getByTestId('account-ssh')).toHaveText('SSH key')
  await expect(rows.nth(0)).toContainText('No commit name or email yet')
  await expect(rows.nth(1)).toContainText('@bob')
  await expect(rows.nth(1)).toContainText('Bob <bob@example.com>')
  await expect(rows.nth(1).getByTestId('account-projects')).toHaveText('0 projects')
  await expect(rows.nth(1).getByTestId('account-ssh')).toHaveText('No SSH key')
  await expect(rows.nth(1).getByTestId('default-badge')).toHaveCount(0)
  await expect(page.getByTestId('accounts-count')).toHaveText('2 accounts')
  await expect(page.getByTestId('accounts-empty')).toHaveCount(0)
})

test('one account reads "1 account" and "1 project"', async ({ page }) => {
  await withState(page, { profiles: [{ id: 'a1', label: 'Solo', username: 's' }], repos: [{ path: 'C:\\a', name: 'a', account: 'a1' }], default: 'a1' })
  await expect(page.getByTestId('accounts-count')).toHaveText('1 account')
  await expect(page.getByTestId('account-projects')).toHaveText('1 project')
})

test('a hostile colour from the engine is not put into the page', async ({ page }) => {
  await withState(page, { profiles: [{ id: 'a1', label: 'X', username: 'x', color: 'red;background:url(http://evil.example/x)' }] })
  await expect(page.getByTestId('account-row')).toHaveCount(1)
  const style = await page.locator('.avatar').first().getAttribute('style')
  expect(style ?? '').not.toContain('evil')
})

test('offline: the page says why instead of showing an empty list', async ({ page }) => {
  await page.goto(`/?engine=${ENGINE}&token=wrong-token-123456#/accounts`)
  await expect(page.getByTestId('accounts-offline')).toContainText('engine is not connected')
  await expect(page.getByTestId('accounts-empty')).toHaveCount(0)
  await expect(page.getByTestId('add-account')).toBeDisabled()
})

test('an engine error is shown, not hidden', async ({ page }) => {
  await page.route('**/api/state', (r) => r.fulfill({ status: 500, json: { error: 'cannot read config.json' } }))
  await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/accounts`)
  // the first state call fails, so the app shows the engine as not connected
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-state', 'offline')
  await expect(page.getByTestId('accounts-offline')).toBeVisible()
})
