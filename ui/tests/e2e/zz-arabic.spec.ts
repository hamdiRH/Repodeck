import { test, expect } from '@playwright/test'

// Patch 0060: Arabic and the right-to-left layout. Stateful stand-in for the engine on port 4180.
const ENGINE = 'http://127.0.0.1:4180'
const TOKEN = 'e2e-token-0123456789'
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, GET, OPTIONS' }

async function setup(page: any, lang: string) {
  const sent: { action: string; body: any }[] = []
  const state: Record<string, any> = { profiles: [], default: '', folders: [], repos: [], version: '0.5.0', welcome: true, lang }
  await page.route(`${ENGINE}/api/**`, async (route: any) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const action = req.url().split('/api/')[1]!
    const body = req.postDataJSON() ?? {}
    if (action === 'lang') { sent.push({ action, body }); state.lang = body.lang }
    if (action === 'status') return route.fulfill({ headers: CORS, json: { gcm: [], gcmAvailable: true, ghInstalled: false, gh: {} } })
    if (['dashboard-info', 'update-check', 'notices'].includes(action)) return route.fulfill({ headers: CORS, json: {} })
    return route.fulfill({ headers: CORS, json: state })
  })
  return sent
}

test('choosing Arabic turns the page right to left, puts the sidebar on the right, and English turns it back', async ({ page }) => {
  const sent = await setup(page, 'en')
  await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/settings`)
  const html = page.locator('html')
  await expect(html).toHaveAttribute('dir', 'ltr')
  const side = page.getByTestId('sidebar')
  await expect(side).toBeVisible()
  const ltrBox = await side.boundingBox()
  expect(ltrBox!.x).toBeLessThan(50)

  await page.getByTestId('set-lang-ar').click()
  await expect.poll(() => sent[0]?.body).toEqual({ lang: 'ar' })
  await expect(html).toHaveAttribute('lang', 'ar')
  await expect(html).toHaveAttribute('dir', 'rtl')
  await expect(page.getByTestId('set-lang-ar')).toHaveAttribute('aria-pressed', 'true')
  const vw = page.viewportSize()!.width
  await expect.poll(async () => ((await side.boundingBox())!.x + (await side.boundingBox())!.width)).toBeGreaterThan(vw - 50)

  await page.getByTestId('set-lang-en').click()
  await expect(html).toHaveAttribute('dir', 'ltr')
  await expect(html).toHaveAttribute('lang', 'en')
})

test('a saved Arabic choice shows the empty screens in Arabic, right to left, and the window buttons stay on the right', async ({ page }) => {
  await setup(page, 'ar')
  await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/accounts`)
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  const empty = page.getByTestId('accounts-empty')
  await expect(empty).toBeVisible()
  expect(await empty.innerText()).toMatch(/[\u0600-\u06FF]/)
  await expect(page.getByTestId('empty-add-account')).toContainText(/[\u0600-\u06FF]/)
  const bar = await page.locator('.titlebar').boundingBox()
  expect(bar!.width).toBeGreaterThan(300)
  const ctl = page.locator('.wincontrols')
  if (await ctl.count()) {
    const b = await ctl.boundingBox()
    expect(b!.x + b!.width).toBeGreaterThan(page.viewportSize()!.width - 8)
  }
})
