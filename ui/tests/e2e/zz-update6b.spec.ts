import { test, expect, type Page } from '@playwright/test'

// Patch 0075: the update card on About (board: About and update). Engine answers are replaced; the window is a small stand-in.
const ENGINE = 'http://127.0.0.1:4180'
const TOKEN = 'e2e-token-0123456789'
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, GET, OPTIONS' }
const NEWER = { enabled: true, available: true, current: '0.5.0', latest: '0.6.0', notes: '## Design match\n* **Faster** scan', asset: { name: 'Repodeck-Setup.exe', size: 19293798 } }

type Opt = { check?: unknown; checkDelay?: boolean; download?: { status: number; body: unknown; hold?: boolean }; progress?: unknown }

async function open(page: Page, o: Opt) {
  await page.addInitScript(({ engine, token }) => {
    ;(window as any).__TAURI__ = { core: { invoke: async (cmd: string) => { if (cmd === 'engine_info') return JSON.stringify({ baseUrl: engine, token, kind: 'setup' }); if (cmd === 'install_update') return new Promise(() => {}); throw new Error('unknown ' + cmd) } } }
  }, { engine: ENGINE, token: TOKEN })
  await page.route(`${ENGINE}/api/update-check`, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    if (o.checkDelay) await new Promise((r) => setTimeout(r, 4000))
    return route.fulfill({ headers: CORS, json: o.check ?? { enabled: true, available: false, current: '0.5.0', latest: '0.5.0' } })
  })
  await page.route(`${ENGINE}/api/update-progress`, (route) => route.request().method() === 'OPTIONS' ? route.fulfill({ status: 204, headers: CORS }) : route.fulfill({ headers: CORS, json: o.progress ?? { active: false, done: 0, total: 0 } }))
  await page.route(`${ENGINE}/api/update-download`, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const d = o.download ?? { status: 200, body: { path: 'C:\\x.exe', version: '0.6.0' } }
    if (d.hold) await new Promise((r) => setTimeout(r, 6000))
    return route.fulfill({ status: d.status, headers: CORS, json: d.body })
  })
  await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/about`)
}

test('up to date: version pill, last checked time and Check now', async ({ page }) => {
  await open(page, {})
  const card = page.getByTestId('about-update')
  await expect(card).toHaveAttribute('data-step', 'current')
  await expect(page.getByTestId('about-current-version')).toHaveText(/^v0\.5\.0$/)
  await expect(page.getByTestId('about-checked')).toContainText('Last checked at')
  await expect(page.getByTestId('about-check')).toBeVisible()
})

test('checking shows a moving bar, and Cancel stops it', async ({ page }) => {
  await open(page, { checkDelay: true })
  await page.getByTestId('about-check').or(page.getByTestId('about-cancel')).first().waitFor()
  if (await page.getByTestId('about-check').count()) await page.getByTestId('about-check').click()
  await expect(page.getByTestId('about-update')).toHaveAttribute('data-step', 'checking')
  await expect(page.getByTestId('about-bar')).toBeVisible()
  await page.getByTestId('about-cancel').click()
  await expect(page.getByTestId('about-update')).not.toHaveAttribute('data-step', 'checking')
})

test('available: notes line, signature pill, size, Later hides and Show brings it back', async ({ page }) => {
  await open(page, { check: NEWER })
  await expect(page.getByTestId('about-update')).toHaveAttribute('data-step', 'available')
  await expect(page.getByTestId('about-update')).toContainText('Version 0.6.0 is ready')
  await expect(page.getByTestId('about-notes-line')).toHaveText('Design match Faster scan')
  await expect(page.getByTestId('about-signed')).toContainText('Signature checked')
  await expect(page.getByTestId('about-size')).toHaveText('18.4 MB')
  await page.getByTestId('about-later-btn').click()
  await expect(page.getByTestId('about-later')).toBeVisible()
  await expect(page.getByTestId('about-apply')).toHaveCount(0)
  await page.getByTestId('about-show').click()
  await expect(page.getByTestId('about-apply')).toBeVisible()
})

test('downloading: bar with size and percent from the engine, and Cancel goes back to available', async ({ page }) => {
  await open(page, { check: NEWER, progress: { active: true, done: 12373196, total: 19293798 }, download: { status: 200, body: {}, hold: true } })
  await page.getByTestId('about-apply').click()
  await expect(page.getByTestId('about-update')).toHaveAttribute('data-step', 'working')
  await expect(page.getByTestId('about-size-line')).toHaveText('11.8 of 18.4 MB')
  await expect(page.getByTestId('about-percent')).toHaveText('64%')
  await expect(page.getByTestId('about-bar')).toHaveAttribute('aria-valuenow', '64')
  await page.getByTestId('about-cancel').click()
  await expect(page.getByTestId('about-update')).toHaveAttribute('data-step', 'available')
})

test('a failed update shows the warning card with the reason, Retry and the release page', async ({ page }) => {
  await open(page, { check: NEWER, download: { status: 400, body: { error: 'the downloaded file does not match its signed checksum and was deleted' } } })
  await page.getByTestId('about-apply').click()
  await expect(page.getByTestId('about-fail')).toBeVisible()
  await expect(page.getByTestId('about-fail')).toContainText('Update was not used')
  await expect(page.getByTestId('about-fail-text')).toContainText('signed checksum')
  await expect(page.getByTestId('about-retry')).toBeVisible()
  await expect(page.getByTestId('about-release')).toHaveAttribute('href', /github\.com\/hamdiRH\/Repodeck\/releases/)
})
