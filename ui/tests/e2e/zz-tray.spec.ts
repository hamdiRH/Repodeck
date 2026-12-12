import { test, expect, type Page } from '@playwright/test'

// Patch 0056: tray. The window tells the desktop program what closing it should do, and Settings has the switch.
const ENGINE = 'http://127.0.0.1:4180'
const TOKEN = 'e2e-token-0123456789'
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, GET, OPTIONS' }
type Mock = { state: Record<string, any>; sent: { action: string; body: any }[] }

async function open(page: Page, state: Record<string, unknown>): Promise<Mock> {
  const m: Mock = { sent: [], state: { welcome: true, profiles: [], default: '', repos: [], folders: [], version: '0.5.0', tray: true, trayKeep: true, ...state } }
  await page.addInitScript(({ engine, token }) => {
    const w = window as any
    w.__invoked = []
    w.__TAURI__ = { core: { invoke: async (cmd: string, args: unknown) => {
      w.__invoked.push([cmd, args])
      if (cmd === 'engine_info') return JSON.stringify({ baseUrl: engine, token, kind: 'setup' })
      if (cmd === 'set_keep_in_tray') return null
      throw new Error('unknown ' + cmd)
    } } }
  }, { engine: ENGINE, token: TOKEN })
  await page.route(`${ENGINE}/api/**`, async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const action = req.url().split('/api/')[1]!
    const body = req.postDataJSON() ?? {}
    if (action === 'state') return route.fulfill({ headers: CORS, json: m.state })
    if (['git-status', 'status', 'verify', 'update-check', 'dashboard-info'].includes(action)) return route.fulfill({ headers: CORS, json: {} })
    m.sent.push({ action, body })
    if (action === 'tray-keep') m.state.trayKeep = body.all === true
    return route.fulfill({ headers: CORS, json: m.state })
  })
  await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/settings`)
  await expect(page.getByTestId('settings')).toBeVisible()
  return m
}

// the window first says "no" (the safe default) until the engine has answered, so the last call is what counts
const lastKeep = (page: Page) => page.evaluate(() => (window as any).__invoked.filter((c: unknown[]) => c[0] === 'set_keep_in_tray').map((c: unknown[]) => (c[1] as any).on).at(-1))

test('with the tray icon showing and the switch on, the window is told to keep running when closed', async ({ page }) => {
  await open(page, {})
  await expect(page.getByTestId('set-tray')).toBeChecked()
  await expect.poll(() => lastKeep(page)).toBe(true)
})

test('switching it off is saved in the engine and the window is told at once', async ({ page }) => {
  const m = await open(page, {})
  await page.getByTestId('set-tray').click()
  await expect(page.getByTestId('set-tray')).not.toBeChecked()
  expect(m.sent.find((s) => s.action === 'tray-keep')?.body).toEqual({ all: false })
  await expect.poll(() => lastKeep(page)).toBe(false)
  await page.getByTestId('set-tray').click()
  await expect(page.getByTestId('set-tray')).toBeChecked()
  await expect.poll(() => lastKeep(page)).toBe(true)
})

test('without a tray icon the switch is off limits, explains why, and closing ends the app', async ({ page }) => {
  await open(page, { tray: false })
  await expect(page.getByTestId('set-tray')).toBeDisabled()
  await expect(page.getByTestId('settings')).toContainText('The tray icon is not showing, so closing the window ends Repodeck.')
  await expect.poll(() => lastKeep(page)).toBe(false)
})
