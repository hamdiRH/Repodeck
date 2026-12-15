import { test, expect, type Page } from '@playwright/test'

// Patch 0058: error and empty states (board: States). Stateful stand-in for the engine on port 4180.
const ENGINE = 'http://127.0.0.1:4180'
const TOKEN = 'e2e-token-0123456789'
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, GET, OPTIONS' }
const PROFILE = { id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '#2D6BE0' }
const proj = (path: string, missing = false) => ({ path, name: path.split('\\').pop(), github: 'bob/x', ssh: false, account: '', warnings: [], missing })

type Mock = { state: Record<string, any>; sent: { action: string; body: any }[]; fail: Record<string, string> }

async function open(page: Page, hash: string, state: Record<string, unknown> = {}, gitStatus: unknown = {}): Promise<Mock> {
  const m: Mock = { sent: [], fail: {}, state: { profiles: [PROFILE], default: 'a1', folders: ['C:\\Code'], repos: [], version: '0.5.0', welcome: true, ...state } }
  await page.route(`${ENGINE}/api/**`, async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const action = req.url().split('/api/')[1]!
    const body = req.postDataJSON() ?? {}
    if (action === 'state') return route.fulfill({ headers: CORS, json: m.state })
    if (action === 'git-status') return route.fulfill({ headers: CORS, json: gitStatus })
    if (action === 'status') return route.fulfill({ headers: CORS, json: { gcm: ['bob'], gcmAvailable: true, ghInstalled: false, gh: {} } })
    if (['dashboard-info', 'update-check', 'notices'].includes(action)) return route.fulfill({ headers: CORS, json: {} })
    if (action === 'verify') return route.fulfill({ headers: CORS, json: { message: 'ok' } })
    m.sent.push({ action, body })
    if (m.fail[action]) return route.fulfill({ status: 400, headers: CORS, json: { error: m.fail[action] } })
    if (action === 'relocate-project') m.state.repos = m.state.repos.map((r: any) => (r.path === body.path ? proj(body.to) : r))
    if (action === 'remove-project') m.state.repos = m.state.repos.filter((r: any) => r.path !== body.path)
    if (action === 'browse') return route.fulfill({ headers: CORS, json: { path: 'E:\\New', parent: 'E:\\', entries: [], roots: false, truncated: false } })
    return route.fulfill({ headers: CORS, json: m.state })
  })
  await page.goto(`/?engine=${ENGINE}&token=${TOKEN}${hash}`)
  return m
}

test('no accounts: the empty screen has the Add account button', async ({ page }) => {
  await open(page, '#/accounts', { profiles: [] })
  await expect(page.getByTestId('accounts-empty')).toBeVisible()
  await page.getByTestId('empty-add-account').click()
  await expect(page.getByTestId('add-dialog')).toBeVisible()
})

test('no projects: the empty screen has Scan folders and Clone', async ({ page }) => {
  await open(page, '#/projects')
  await expect(page.getByTestId('projects-empty')).toBeVisible()
  await page.getByTestId('empty-clone').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByTestId('empty-scan').click()
  await expect(page.getByRole('dialog')).toBeVisible()
})

test('a moved folder says so, and Locate folder points the project at its new place', async ({ page }) => {
  const m = await open(page, '#/projects', { repos: [proj('C:\\Code\\old', true), proj('C:\\Code\\fine')] })
  await page.locator('[data-path="C:\\\\Code\\\\old"]').getByTestId('project-select').click()
  const row = page.getByTestId('project-panel')
  await expect(row.getByTestId('project-moved')).toContainText('Folder was moved')
  await expect(row.getByTestId('project-workspace')).toHaveCount(0)
  await page.locator('[data-path="C:\\\\Code\\\\fine"]').getByTestId('project-select').click()
  await expect(page.getByTestId('project-moved')).toHaveCount(0)
  await page.locator('[data-path="C:\\\\Code\\\\old"]').getByTestId('project-select').click()
  await row.getByTestId('project-locate').click()
  await expect(page.getByTestId('browse-dialog')).toBeVisible()
  await page.getByTestId('browse-use').click()
  await expect.poll(() => m.sent.find((s) => s.action === 'relocate-project')?.body).toEqual({ path: 'C:\\Code\\old', to: 'E:\\New' })
  await expect(page.getByTestId('project-moved')).toHaveCount(0)
})

test('Locate folder shows the reason when the engine refuses the folder', async ({ page }) => {
  const m = await open(page, '#/projects', { repos: [proj('C:\\Code\\old', true)] })
  m.fail['relocate-project'] = 'this folder is not the top of a Git project'
  await page.getByTestId('project-locate').click()
  await page.getByTestId('browse-use').click()
  await expect(page.getByTestId('projects-problem')).toContainText('Could not use that folder: this folder is not the top of a Git project')
  await expect(page.getByTestId('project-moved')).toBeVisible()
})

test('Remove from list removes a moved project and touches no files', async ({ page }) => {
  const m = await open(page, '#/projects', { repos: [proj('C:\\Code\\old', true)] })
  await page.getByTestId('project-remove-missing').click()
  await expect.poll(() => m.sent.find((s) => s.action === 'remove-project')?.body).toEqual({ path: 'C:\\Code\\old' })
  await expect(page.getByTestId('projects-empty')).toBeVisible()
})

test('offline: the banner shows when the computer goes offline, and goes when it is back', async ({ page }) => {
  await open(page, '#/dashboard')
  await expect(page.getByTestId('offline')).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new Event('offline')))
  await expect(page.getByTestId('offline')).toContainText('You are offline')
  await expect(page.getByTestId('offline')).toContainText('You can still commit and browse history')
  await expect(page.getByTestId('offline-since')).toContainText('Last online')
  await page.getByTestId('offline-retry').click() // the browser still says online, so Try again clears it
  await expect(page.getByTestId('offline')).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new Event('offline')))
  await expect(page.getByTestId('offline')).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(page.getByTestId('offline')).toHaveCount(0)
})

test('Dashboard: when nothing needs you it says so, with a Sync again button', async ({ page }) => {
  const git = { git: { 'C:\\Code\\a': { branch: 'main', changed: 0, ahead: 0, behind: 0, upstream: true, error: false } } }
  const m = await open(page, '#/dashboard', { repos: [proj('C:\\Code\\a')] }, git)
  await expect(page.getByTestId('dash-clear')).toContainText('Nothing needs you')
  await page.getByTestId('dash-clear-sync').click()
  await expect.poll(() => m.sent.some((s) => s.action === 'all-sync')).toBe(true)
})
