import { test, expect, type Page } from '@playwright/test'

// Patch 0071: Add account (board: Add-account). The engine is the read-only mock on port 4180, answered by a small stand-in.
const ENGINE = 'http://127.0.0.1:4180'
const TOKEN = 'e2e-token-0123456789'
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, GET, OPTIONS' }

async function open(page: Page, o: { gh?: boolean; profiles?: unknown[] } = {}) {
  const state: Record<string, any> = { welcome: true, profiles: o.profiles ?? [], default: '', repos: [], folders: [], lang: 'en', version: '0.5.0' }
  const sent: { action: string; body: any }[] = []
  await page.route(`${ENGINE}/api/**`, async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const action = req.url().split('/api/')[1]!
    const body = req.postDataJSON() ?? {}
    if (action === 'state') return route.fulfill({ headers: CORS, json: state })
    if (action === 'dashboard-info') return route.fulfill({ headers: CORS, json: { tools: [{ id: 'git', version: '2.47.1', ok: true, note: '' }, { id: 'gh', version: '2.60', ok: !!o.gh, note: '' }], recent: [] } })
    if (['git-status', 'status', 'verify', 'update-check', 'all-sync'].includes(action)) return route.fulfill({ headers: CORS, json: {} })
    sent.push({ action, body })
    if (action === 'no-reply') return route.fulfill({ headers: CORS, json: { email: '12345+bob@users.noreply.github.com' } })
    if (action === 'save') { state.profiles = [{ id: 'a1', label: 'bob', username: 'bob', name: 'Bob', email: body.profile.email, sshKey: '', color: body.profile.color }]; return route.fulfill({ headers: CORS, json: state }) }
    return route.fulfill({ headers: CORS, json: state })
  })
  await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/accounts`)
  return { sent, state }
}

async function toStep3(page: Page) {
  await page.getByTestId('add-account').click()
  await page.getByTestId('add-user').fill('bob')
  await page.getByTestId('method-gh').check()
  await page.getByTestId('add-continue').click()
  await page.getByTestId('signin-gh-done').click()
  await page.getByTestId('add-continue').click()
}

test('step 1: one card is recommended (browser when gh is not installed, GitHub CLI when it is) and the chosen card is outlined', async ({ page }) => {
  await open(page, { gh: false })
  await page.getByTestId('add-account').click()
  await expect(page.getByTestId('add-step')).toHaveText('Step 1 of 4')
  await expect(page.getByRole('heading', { name: 'How do you want to sign in?' })).toBeVisible()
  await expect(page.getByTestId('method-recommended')).toHaveCount(1)
  await expect(page.locator('.method[data-recommended="true"]')).toContainText('Browser sign-in')
  await page.getByTestId('method-ssh-new').check()
  await expect(page.locator('.method.on')).toContainText('New SSH key')
})

test('step 1: GitHub CLI is first and recommended when gh is installed', async ({ page }) => {
  await open(page, { gh: true })
  await page.getByTestId('add-account').click()
  await expect(page.locator('.method').first()).toContainText('GitHub CLI')
  await expect(page.locator('.method[data-recommended="true"]')).toContainText('GitHub CLI')
})

test('step 3 has the no-reply box and the default box; ticking no-reply fills the email, unticking clears it', async ({ page }) => {
  const m = await open(page)
  await toStep3(page)
  await expect(page.getByRole('heading', { name: 'Commit identity' })).toBeVisible()
  await expect(page.getByTestId('no-reply')).not.toBeChecked()
  await expect(page.getByTestId('make-default')).toBeChecked() // no other account yet
  await page.getByTestId('no-reply').click()
  await expect(page.getByTestId('add-email')).toHaveValue('12345+bob@users.noreply.github.com')
  await expect(page.getByTestId('no-reply')).toBeChecked()
  await page.getByTestId('no-reply').click()
  await expect(page.getByTestId('add-email')).toHaveValue('')
  expect(m.sent.filter((s) => s.action === 'no-reply')).toHaveLength(1)
})

test('after Save the ready screen shows what was set up; Finish closes it, Scan folders asks for a scan', async ({ page }) => {
  const m = await open(page)
  await toStep3(page)
  await page.getByTestId('add-name').fill('Bob')
  await page.getByTestId('no-reply').click()
  await page.getByTestId('add-continue').click()
  await expect(page.getByTestId('review-default')).toHaveText('This will be your default account.')
  await page.getByTestId('add-save').click()
  await expect(page.getByTestId('add-ready-title')).toHaveText('bob is ready')
  await expect(page.getByTestId('add-ready')).toContainText('Signed in with GitHub CLI')
  await expect(page.getByTestId('add-ready')).toContainText('Commit identity saved')
  await expect(page.getByTestId('add-ready')).toContainText('No SSH key yet. Optional.')
  expect(m.sent.find((s) => s.action === 'save')?.body.profile.email).toBe('12345+bob@users.noreply.github.com')
  await page.getByTestId('add-scan').click()
  await expect(page.getByTestId('add-dialog')).toHaveCount(0)
  await expect(page.getByTestId('scan-dialog')).toBeVisible()
})

test('Finish closes the ready screen and the account is in the list', async ({ page }) => {
  await open(page)
  await toStep3(page)
  await page.getByTestId('add-name').fill('Bob')
  await page.getByTestId('add-email').fill('bob@example.com')
  await page.getByTestId('add-continue').click()
  await page.getByTestId('add-save').click()
  await page.getByTestId('add-finish').click()
  await expect(page.getByTestId('add-dialog')).toHaveCount(0)
  await expect(page.getByTestId('account-row')).toHaveCount(1)
})
