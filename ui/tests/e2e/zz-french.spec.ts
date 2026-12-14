import { test, expect } from '@playwright/test'

// Patch 0059: the language switch. Stateful stand-in for the engine on port 4180.
const ENGINE = 'http://127.0.0.1:4180'
const TOKEN = 'e2e-token-0123456789'
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, GET, OPTIONS' }

test('choosing French in Settings changes the texts at once and is saved; English brings them back', async ({ page }) => {
  const sent: { action: string; body: any }[] = []
  const state: Record<string, any> = { profiles: [], default: '', folders: [], repos: [], version: '0.5.0', welcome: true, lang: 'en' }
  await page.route(`${ENGINE}/api/**`, async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const action = req.url().split('/api/')[1]!
    const body = req.postDataJSON() ?? {}
    if (action === 'lang') { sent.push({ action, body }); state.lang = body.lang }
    if (action === 'status') return route.fulfill({ headers: CORS, json: { gcm: [], gcmAvailable: true, ghInstalled: false, gh: {} } })
    if (['dashboard-info', 'update-check', 'notices'].includes(action)) return route.fulfill({ headers: CORS, json: {} })
    return route.fulfill({ headers: CORS, json: state })
  })
  await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/settings`)
  await expect(page.getByTestId('set-lang-en')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.getByTestId('sidebar').locator('.nav-label').first()).toContainText('Dashboard')

  await page.getByTestId('set-lang-fr').click()
  await expect.poll(() => sent[0]?.body).toEqual({ lang: 'fr' })
  await expect(page.getByTestId('sidebar').locator('.nav-label').first()).toContainText('Tableau de bord')
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
  await expect(page.getByTestId('set-lang-fr')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('heading', { name: 'Règles de sécurité' })).toBeVisible()

  await page.getByTestId('set-lang-en').click()
  await expect(page.getByTestId('sidebar').locator('.nav-label').first()).toContainText('Dashboard')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
})

test('a saved French choice shows the empty screens in French', async ({ page }) => {
  const state = { profiles: [], default: '', folders: [], repos: [], version: '0.5.0', welcome: true, lang: 'fr' }
  await page.route(`${ENGINE}/api/**`, async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const action = req.url().split('/api/')[1]!
    if (['dashboard-info', 'update-check', 'notices', 'status'].includes(action)) return route.fulfill({ headers: CORS, json: {} })
    return route.fulfill({ headers: CORS, json: state })
  })
  await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/accounts`)
  await expect(page.getByTestId('accounts-empty')).toContainText('Pas encore de compte GitHub')
  await expect(page.getByTestId('empty-add-account')).toHaveText('Ajouter un compte')
})
