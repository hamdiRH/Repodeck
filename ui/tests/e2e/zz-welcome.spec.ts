import { test, expect, type Page } from '@playwright/test'

// Patch 0055: Welcome first run (board: Welcome). The engine on port 4180 answered by a small stand-in.
const ENGINE = 'http://127.0.0.1:4180'
const TOKEN = 'e2e-token-0123456789'
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, GET, OPTIONS' }
const TOOLS = [
  { id: 'git', version: '2.47.1', ok: true, note: '', path: 'C:\\Program Files\\Git\\cmd\\git.exe' },
  { id: 'gh', version: '', ok: false, note: 'not installed' },
  { id: 'ssh-agent', version: '', ok: true, note: 'no keys' },
  { id: 'credential-helper', version: '', ok: true, note: 'manager' },
]
type Mock = { state: Record<string, any>; sent: { action: string; body: any }[] }

async function open(page: Page, o: { state?: Record<string, unknown>; tools?: unknown[]; hash?: string } = {}): Promise<Mock> {
  const m: Mock = { sent: [], state: { welcome: false, profiles: [], default: '', repos: [], folders: [], autostart: false, lang: 'en', version: '0.5.0', ...o.state } }
  await page.route(`${ENGINE}/api/**`, async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const action = req.url().split('/api/')[1]!
    const body = req.postDataJSON() ?? {}
    if (action === 'state') return route.fulfill({ headers: CORS, json: m.state })
    if (action === 'dashboard-info') return route.fulfill({ headers: CORS, json: { tools: o.tools ?? TOOLS, recent: [] } })
    if (['git-status', 'status', 'verify', 'update-check'].includes(action)) return route.fulfill({ headers: CORS, json: {} })
    m.sent.push({ action, body })
    if (action === 'welcome-done') m.state.welcome = true
    if (action === 'autostart') m.state.autostart = body.all === true
    if (action === 'update-auto') m.state.updateAuto = body.all === true
    return route.fulfill({ headers: CORS, json: m.state })
  })
  await page.goto(`/?engine=${ENGINE}&token=${TOKEN}${o.hash ?? '#/projects'}`)
  return m
}

test('a new install opens on the welcome step, with no sidebar', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('welcome')).toHaveAttribute('data-step', 'welcome')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Welcome to Repodeck')
  await expect(page.getByTestId('wel-step-welcome')).toHaveAttribute('aria-current', 'step')
  await expect(page.getByTestId('main')).toHaveCount(0)
})

test('an existing user, or a finished welcome, never sees it', async ({ page }) => {
  await open(page, { state: { welcome: true } })
  await expect(page.getByTestId('main')).toBeVisible()
  await expect(page.getByTestId('welcome')).toHaveCount(0)
})

test('a user who already has an account skips it even if the flag is missing', async ({ page }) => {
  await open(page, { state: { profiles: [{ id: 'a1', label: 'P', username: 'bob', name: '', email: '', sshKey: '', color: '' }], default: 'a1' } })
  await expect(page.getByTestId('main')).toBeVisible()
  await expect(page.getByTestId('welcome')).toHaveCount(0)
})

test('Check this computer shows what was found, with the optional one marked and a help link', async ({ page }) => {
  await open(page)
  await page.getByTestId('wel-next').click()
  await expect(page.getByTestId('welcome')).toHaveAttribute('data-step', 'check')
  await expect(page.getByTestId('wel-git')).toContainText('2.47.1 · C:\\Program Files\\Git\\cmd\\git.exe')
  await expect(page.getByTestId('wel-git')).toHaveAttribute('data-found', 'true')
  await expect(page.getByTestId('wel-gh')).toHaveAttribute('data-found', 'false')
  await expect(page.getByTestId('wel-gh')).toContainText('optional')
  await expect(page.getByTestId('wel-help-gh')).toHaveAttribute('href', 'https://cli.github.com/')
  await expect(page.getByTestId('wel-gcm')).toHaveAttribute('data-found', 'true')
  await expect(page.getByTestId('wel-next')).toBeEnabled()
})

test('without Git, Continue is off and Check again looks again', async ({ page }) => {
  await open(page, { tools: [{ id: 'git', version: '', ok: false, note: 'not installed' }] })
  await page.getByTestId('wel-next').click()
  await expect(page.getByTestId('wel-gitneeded')).toBeVisible()
  await expect(page.getByTestId('wel-next')).toBeDisabled()
  await expect(page.getByTestId('wel-help-git')).toHaveAttribute('href', 'https://git-scm.com/download/win')
  await page.getByTestId('wel-again').click()
  await expect(page.getByTestId('wel-gitneeded')).toBeVisible()
})

test('start with Windows is saved at once; Back goes to the step before', async ({ page }) => {
  const m = await open(page)
  await page.getByTestId('wel-next').click()
  await page.getByTestId('wel-autostart').click()
  await expect(page.getByTestId('wel-autostart')).toBeChecked()
  expect(m.sent.find((s) => s.action === 'autostart')?.body).toEqual({ all: true })
  await page.getByTestId('wel-back').click()
  await expect(page.getByTestId('welcome')).toHaveAttribute('data-step', 'welcome')
  await expect(page.getByTestId('wel-back')).toHaveCount(0)
})

test('the account step opens the Add account window; the project step opens Scan folders', async ({ page }) => {
  await open(page)
  await page.getByTestId('wel-next').click()
  await page.getByTestId('wel-next').click()
  await expect(page.getByTestId('welcome')).toHaveAttribute('data-step', 'account')
  await page.getByTestId('wel-add-account').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByTestId('wel-next').click()
  await expect(page.getByTestId('welcome')).toHaveAttribute('data-step', 'projects')
  await expect(page.getByTestId('wel-projects')).toHaveText('No projects yet.')
  await page.getByTestId('wel-scan').click()
  await expect(page.getByRole('dialog')).toBeVisible()
})

test('Finish saves that the welcome is done and opens the Dashboard; the steps do not come back', async ({ page }) => {
  const m = await open(page)
  for (let i = 0; i < 3; i++) await page.getByTestId('wel-next').click()
  await page.getByTestId('wel-finish').click()
  await expect(page.getByTestId('welcome')).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard')
  expect(m.sent.filter((s) => s.action === 'welcome-done')).toHaveLength(1)
  await page.reload()
  await expect(page.getByTestId('welcome')).toHaveCount(0)
})

test('Skip setup works from the first step', async ({ page }) => {
  const m = await open(page)
  await page.getByTestId('wel-skip').click()
  await expect(page.getByTestId('welcome')).toHaveCount(0)
  expect(m.sent.some((s) => s.action === 'welcome-done')).toBe(true)
})

test('French can be chosen in the welcome steps and is sent to the engine; Arabic can be chosen too', async ({ page }) => {
  const m = await open(page)
  await expect(page.getByTestId('wel-lang-en')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('wel-lang-fr')).toBeEnabled()
  await page.getByTestId('wel-lang-fr').click()
  await expect.poll(() => m.sent.find((s) => s.action === 'lang')?.body).toEqual({ lang: 'fr' })
  await expect(page.getByTestId('wel-lang-ar')).toBeEnabled()
})

// Patch 0070: board Welcome. Plain words for the Credential Manager, no "optional" there, auto-update box.
test('the Credential Manager row says in plain words where passwords stay, with no raw note and no "optional"', async ({ page }) => {
  await open(page)
  await page.getByTestId('wel-next').click()
  await expect(page.getByTestId('wel-gcm')).toContainText('Passwords and tokens stay in Windows')
  await expect(page.getByTestId('wel-gcm')).not.toContainText('manager')
  await expect(page.getByTestId('wel-gcm')).not.toContainText('optional')
  await expect(page.getByTestId('wel-gh')).toContainText('optional')
  await expect(page.getByTestId('wel-detail-gcm')).toHaveCount(0)
})

test('the GitHub CLI row keeps the normal text colour and the UI font; only found tools show a mono path', async ({ page }) => {
  await open(page)
  await page.getByTestId('wel-next').click()
  const row = page.getByTestId('wel-gh')
  const text = await row.evaluate((el) => getComputedStyle(el.querySelector('b')!).color)
  const body = await page.evaluate(() => getComputedStyle(document.body).color)
  expect(text).toBe(await page.getByTestId('wel-git').evaluate((el) => getComputedStyle(el.querySelector('b')!).color))
  expect(body).toBe(text)
  const family = await row.evaluate((el) => getComputedStyle(el.querySelector('.small')!).fontFamily)
  expect(family).not.toContain('Mono')
  await expect(page.getByTestId('wel-detail-git')).toBeVisible()
})

test('Check for updates automatically is on by default and is saved when you change it', async ({ page }) => {
  const m = await open(page)
  await page.getByTestId('wel-next').click()
  await expect(page.getByTestId('wel-autoupdate')).toBeChecked()
  await page.getByTestId('wel-autoupdate').click()
  await expect(page.getByTestId('wel-autoupdate')).not.toBeChecked()
  expect(m.sent.find((x) => x.action === 'update-auto')?.body).toEqual({ all: false })
})
