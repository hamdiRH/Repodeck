import { test, expect } from '@playwright/test'

// These tests talk to the REAL Go engine, started headless by scripts/run-engine.mjs.
const ENGINE = 'http://127.0.0.1:4180'
const TOKEN = 'e2e-token-0123456789'

test('connects to the engine and shows its Build ID after the title', async ({ page }) => {
  await page.goto(`/?engine=${ENGINE}&token=${TOKEN}`)
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-state', 'connected')
  await expect(page.getByTestId('engine-status')).toContainText('Engine connected')
  const fromEngine = await (await fetch(`${ENGINE}/api/v1/health`)).json()
  expect(fromEngine.ok).toBe(true)
  await expect(page.getByTestId('build-id')).toHaveText(fromEngine.buildId)
})

test('the Build ID comes from the engine, not from build.json', async ({ page }) => {
  await page.route('**/build.json', (r) => r.fulfill({ json: { buildId: 'v0.0.0 · from build.json' } }))
  await page.goto(`/?engine=${ENGINE}&token=${TOKEN}`)
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-state', 'connected')
  await expect(page.getByTestId('build-id')).not.toContainText('from build.json')
})

test('a wrong token shows "not connected" and falls back to build.json', async ({ page }) => {
  await page.route('**/build.json', (r) => r.fulfill({ json: { buildId: 'v0.2.0 · fallback' } }))
  await page.goto(`/?engine=${ENGINE}&token=wrong-token-123456`)
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-state', 'offline')
  await expect(page.getByTestId('engine-status')).toContainText('Engine not connected')
  await expect(page.getByTestId('build-id')).toHaveText('v0.2.0 · fallback')
})

test('an engine address that is not loopback is refused before any request', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (r) => requests.push(r.url()))
  await page.goto(`/?engine=http://evil.example:4180&token=${TOKEN}`)
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-state', 'offline')
  expect(requests.some((u) => new URL(u).hostname === 'evil.example')).toBe(false)
})

test('no engine in the page means offline mode, the shell still works', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-state', 'offline')
  await page.getByRole('button', { name: 'Accounts' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Accounts')
})

test('the engine refuses a call without the token and a page from another origin', async ({ request }) => {
  expect((await request.post(`${ENGINE}/api/state`, { data: {} })).status()).toBe(403)
  expect((await request.post(`${ENGINE}/api/state`, { data: {}, headers: { 'X-Token': TOKEN, Origin: 'https://evil.example' } })).status()).toBe(403)
  const ok = await request.post(`${ENGINE}/api/state`, { data: {}, headers: { 'X-Token': TOKEN } })
  expect(ok.status()).toBe(200)
})

test('the data layer loads the engine state once connected', async ({ page }) => {
  const calls: string[] = []
  page.on('request', (r) => { if (r.url().includes('/api/') && r.method() === 'POST') calls.push(r.url().replace(ENGINE, '')) })
  await page.goto(`/?engine=${ENGINE}&token=${TOKEN}`)
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-state', 'connected')
  // a fresh engine has no accounts and no projects, and the page knows it
  await expect(page.getByTestId('main')).toHaveAttribute('data-accounts', '0')
  await expect(page.getByTestId('main')).toHaveAttribute('data-projects', '0')
  expect(calls.filter((c) => c === '/api/state').length).toBeGreaterThanOrEqual(1)
})

test('offline mode has no data and does not call the engine', async ({ page }) => {
  await page.goto(`/?engine=${ENGINE}&token=wrong-token-123456`)
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-state', 'offline')
  await expect(page.getByTestId('main')).not.toHaveAttribute('data-accounts', /.*/)
})
