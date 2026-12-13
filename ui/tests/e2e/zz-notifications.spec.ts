import { test, expect, type Page } from '@playwright/test'

// Patch 0057: the bell, its panel, and the pause switch in Settings.
const ENGINE = 'http://127.0.0.1:4180'
const TOKEN = 'e2e-token-0123456789'
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, GET, OPTIONS' }
type Item = { id: string; kind: string; key: string; title: string; text: string; at: number; read: boolean }
type Mock = { items: Item[]; paused: boolean; sent: { action: string; body: any }[] }

const NOW = Date.now()
const seed = (): Item[] => [
  { id: 'n1', kind: 'warn', key: 'behind', title: '2 projects are behind', text: 'api, web', at: NOW - 4 * 60_000, read: false },
  { id: 'n2', kind: 'info', key: 'update:0.6.0', title: 'Update 0.6.0 is ready', text: 'Open Repodeck to install it.', at: NOW - 3 * 3_600_000, read: false },
  { id: 'n3', kind: 'ok', key: '', title: 'Scan finished', text: '5 projects in the list, 1 new', at: NOW - 2 * 86_400_000, read: true },
]

async function open(page: Page, items: Item[] = seed(), hash = '#/dashboard', profiles: unknown[] = []): Promise<Mock> {
  const m: Mock = { items, paused: false, sent: [] }
  await page.addInitScript(({ engine, token }) => {
    (window as any).__TAURI__ = { core: { invoke: async (cmd: string) => {
      if (cmd === 'engine_info') return JSON.stringify({ baseUrl: engine, token, kind: 'setup' })
      return null
    } } }
  }, { engine: ENGINE, token: TOKEN })
  const list = () => ({ notices: m.items, unread: m.items.filter((n) => !n.read).length, paused: m.paused })
  await page.route(`${ENGINE}/api/**`, async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const action = req.url().split('/api/')[1]!
    const body = req.postDataJSON() ?? {}
    if (action === 'state') return route.fulfill({ headers: CORS, json: { welcome: true, profiles, default: '', repos: [], folders: [], version: '0.5.0', tray: true, trayKeep: true } })
    if (action.startsWith('notice')) {
      if (action !== 'notices') m.sent.push({ action, body })
      if (action === 'notices-read') m.items = m.items.map((n) => (body.all || n.id === body.id ? { ...n, read: true } : n))
      if (action === 'notices-clear') m.items = []
      if (action === 'notices-pause') m.paused = body.all === true
      return route.fulfill({ headers: CORS, json: list() })
    }
    if (action === 'status') return route.fulfill({ headers: CORS, json: { gcm: ['bob', 'bob-work'], gcmAvailable: true, ghInstalled: false, gh: {} } })
    if (action === 'verify') return body.id === 'a2' ? route.fulfill({ status: 400, headers: CORS, json: { error: 'the saved login has expired, sign out and sign in again' } }) : route.fulfill({ headers: CORS, json: { message: 'ok' } })
    return route.fulfill({ headers: CORS, json: {} })
  })
  await page.goto(`/?engine=${ENGINE}&token=${TOKEN}${hash}`)
  return m
}

test('the bell shows how many are new and the panel lists them, newest first, unread highlighted', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('bell-count')).toHaveText('2')
  await page.getByTestId('bell').click()
  await expect(page.getByTestId('notif-panel')).toBeVisible()
  await expect(page.getByTestId('notif-new')).toHaveText('2 new')
  const rows = page.getByTestId('notif-item')
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(0)).toContainText('2 projects are behind')
  await expect(rows.nth(0)).toContainText('4 min')
  await expect(rows.nth(1)).toContainText('3 h')
  await expect(rows.nth(2)).toContainText('2 d')
  await expect(rows.nth(0)).toHaveAttribute('data-read', 'false')
  await expect(rows.nth(2)).toHaveAttribute('data-read', 'true')
})

test('clicking a notice marks it read and opens the screen it is about', async ({ page }) => {
  const m = await open(page)
  await page.getByTestId('bell').click()
  await page.getByTestId('notif-item').first().click()
  await expect(page).toHaveURL(/#\/projects/)
  await expect(page.getByTestId('notif-panel')).toHaveCount(0)
  await expect(page.getByTestId('bell-count')).toHaveText('1')
  expect(m.sent.find((s) => s.action === 'notices-read')?.body).toEqual({ id: 'n1' })
})

test('Mark all read and Clear all talk to the engine and update the bell', async ({ page }) => {
  const m = await open(page)
  await page.getByTestId('bell').click()
  await page.getByTestId('notif-readall').click()
  await expect(page.getByTestId('bell-count')).toHaveCount(0)
  await expect(page.getByTestId('notif-readall')).toBeDisabled()
  await page.getByTestId('notif-clear').click()
  await expect(page.getByTestId('notif-empty')).toBeVisible()
  expect(m.sent.map((s) => s.action)).toEqual(['notices-read', 'notices-clear'])
  expect(m.sent[0]!.body).toEqual({ all: true })
})

test('Escape and a click outside close the panel, and Notification settings opens Settings', async ({ page }) => {
  await open(page)
  await page.getByTestId('bell').click()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('notif-panel')).toHaveCount(0)
  await page.getByTestId('bell').click()
  await page.getByTestId('app-title').click()
  await expect(page.getByTestId('notif-panel')).toHaveCount(0)
  await page.getByTestId('bell').click()
  await page.getByTestId('notif-settings').click()
  await expect(page).toHaveURL(/#\/settings/)
  await expect(page.getByTestId('settings')).toBeVisible()
})

test('the pause switch in Settings pauses Windows notices and the panel says so', async ({ page }) => {
  const m = await open(page, seed(), '#/settings')
  const sw = page.getByTestId('set-notif')
  await expect(sw).not.toBeChecked()
  await sw.click()
  await expect(sw).toBeChecked()
  expect(m.sent.find((s) => s.action === 'notices-pause')?.body).toEqual({ all: true })
  await expect(page.getByTestId('bell-paused')).toBeVisible()
  await page.getByTestId('bell').click()
  await expect(page.getByTestId('notif-paused')).toBeVisible()
})

test('an empty list says what will show up here', async ({ page }) => {
  await open(page, [])
  await page.getByTestId('bell').click()
  await expect(page.getByTestId('notif-empty')).toBeVisible()
  await expect(page.getByTestId('bell-count')).toHaveCount(0)
})

test('an account whose login expired is reported once; a working login clears its old notice', async ({ page }) => {
  const profiles = [
    { id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '' },
    { id: 'a2', label: 'Work', username: 'bob-work', name: 'Bob', email: 'b@w.dev', sshKey: '', color: '' },
  ]
  const m = await open(page, [], '#/accounts', profiles)
  await expect.poll(() => m.sent.length).toBe(2)
  const add = m.sent.find((s) => s.action === 'notice-add')!
  expect(add.body).toMatchObject({ kind: 'danger', key: 'login:a2' })
  expect(add.body.text).toContain('Work')
  expect(JSON.stringify(m.sent)).not.toMatch(/token|password/i)
  expect(m.sent.find((s) => s.action === 'notice-resolve')!.body).toEqual({ key: 'login:a1' })
})
