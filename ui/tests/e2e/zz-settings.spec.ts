import { test, expect, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Patch 0054: Settings (board: Settings). The engine is the read-only mock on port 4180, answered here with a small stateful stand-in.
const ENGINE = 'http://127.0.0.1:4180'
const TOKEN = 'e2e-token-0123456789'
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, GET, OPTIONS' }
const proj = (path: string) => ({ path, name: path.split('\\').pop(), github: 'bob/x', ssh: false, account: '', warnings: [], missing: false })

type Mock = { checks: number; state: Record<string, any>; sent: { action: string; body: any }[]; fail: Record<string, string> }

async function open(page: Page, o: { desktop?: boolean; state?: Record<string, unknown>; update?: unknown } = {}): Promise<Mock> {
  const m: Mock = {
    checks: 0,
    sent: [],
    fail: {},
    state: {
      profiles: [{ id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '#2D6BE0' }], default: 'a1',
      folders: ['C:\\Code', 'D:\\Work\\clients'], repos: [proj('C:\\Code\\a'), proj('C:\\Code\\b'), proj('D:\\Work\\clients\\c')],
      terminal: 'auto', cmderPath: '', autostart: false, lang: 'en', version: '0.5.0', buildId: 'build 61 · abc1234', channel: 'stable', ...o.state,
    },
  }
  if (o.desktop) {
    await page.addInitScript(({ engine, token }) => {
      ;(window as any).__TAURI__ = { core: { invoke: async (cmd: string) => { if (cmd === 'engine_info') return JSON.stringify({ baseUrl: engine, token, kind: 'setup' }); throw new Error('unknown ' + cmd) } } }
    }, { engine: ENGINE, token: TOKEN })
  }
  await page.route(`${ENGINE}/api/**`, async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const action = req.url().split('/api/')[1]!
    const body = req.postDataJSON() ?? {}
    if (action === 'state') return route.fulfill({ headers: CORS, json: m.state })
    if (action === 'update-check') m.checks++
    if (action === 'update-check') return route.fulfill({ headers: CORS, json: o.update ?? { enabled: true, current: '0.5.0' } })
    if (['git-status', 'status', 'verify', 'dashboard-info', 'all-sync'].includes(action)) return route.fulfill({ headers: CORS, json: {} })
    m.sent.push({ action, body })
    if (m.fail[action]) return route.fulfill({ status: 400, headers: CORS, json: { error: m.fail[action] } })
    if (action === 'autostart') m.state.autostart = body.all === true
    if (action === 'terminal-choice') { m.state.terminal = body.terminal; m.state.cmderPath = body.cmderPath ?? '' }
    if (action === 'lang') m.state.lang = body.lang
    if (action === 'editor-choice') { m.state.editor = body.editor; m.state.editorPath = body.editorPath ?? '' }
    if (action === 'update-auto') m.state.updateAuto = body.all === true
    if (action === 'scan') m.state.folders = body.folders
    if (action === 'browse') return route.fulfill({ headers: CORS, json: { path: 'E:\\New', parent: 'E:\\', entries: [], roots: false, truncated: false } })
    return route.fulfill({ headers: CORS, json: m.state })
  })
  await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/settings`)
  await expect(page.getByTestId('settings')).toBeVisible()
  await expect(page.getByTestId('set-folders')).toBeVisible()
  return m
}

test('the page has its heading, the five cards and no Planned pill', async ({ page }) => {
  await open(page)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Settings')
  await expect(page.getByTestId('planned')).toHaveCount(0)
  for (const h of ['General', 'Appearance and language', 'Updates', 'Scan folders', 'Safety rules']) await expect(page.getByRole('heading', { level: 2, name: h })).toBeVisible()
  await expect(page.getByTestId('set-rules').locator('li')).toHaveCount(7)
  await expect(page.getByTestId('set-rules')).toContainText('Force push is never used.')
})

test('start with Windows saves at once, and a failure shows the reason and keeps the old value', async ({ page }) => {
  const m = await open(page)
  const sw = page.getByTestId('set-autostart')
  await expect(sw).not.toBeChecked()
  await sw.click()
  await expect(sw).toBeChecked()
  expect(m.sent.find((s) => s.action === 'autostart')?.body).toEqual({ all: true })
  m.fail.autostart = 'only available on Windows'
  await sw.click()
  await expect(page.getByTestId('settings-error')).toContainText('only available on Windows')
  await expect(sw).toBeChecked()
})

test('terminal choice is saved; Cmder asks for its folder and Save sends it', async ({ page }) => {
  const m = await open(page)
  await page.getByTestId('set-terminal').selectOption('wt')
  await expect.poll(() => m.sent.find((s) => s.action === 'terminal-choice')?.body).toEqual({ terminal: 'wt', cmderPath: '' })
  await expect(page.getByTestId('set-cmder-row')).toHaveCount(0)
  await page.getByTestId('set-terminal').selectOption('cmder')
  await expect(page.getByTestId('set-cmder-row')).toBeVisible()
  await page.getByTestId('set-cmder').fill('C:\\Tools\\cmder')
  await page.getByTestId('set-cmder-save').click()
  await expect.poll(() => m.sent.filter((s) => s.action === 'terminal-choice').at(-1)?.body).toEqual({ terminal: 'cmder', cmderPath: 'C:\\Tools\\cmder' })
  await expect(page.getByTestId('set-cmder-save')).toBeDisabled()
})

test('theme: Light, Dark and System change the page and survive a reload', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await open(page)
  const html = page.locator('html')
  await expect(page.getByTestId('set-theme-dark')).toHaveAttribute('aria-pressed', 'true')
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await page.getByTestId('set-theme-light').click()
  await expect(html).toHaveAttribute('data-theme', 'light')
  await page.getByTestId('set-theme-dark').click()
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await page.getByTestId('set-theme-system').click()
  await expect(html).toHaveAttribute('data-theme', 'light') // Windows is light here
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(html).toHaveAttribute('data-theme', 'dark') // follows Windows live
  await page.reload()
  await expect(page.getByTestId('set-theme-system')).toHaveAttribute('aria-pressed', 'true')
})

test('language: English is chosen, French and Arabic can be picked', async ({ page }) => {
  const m = await open(page)
  await expect(page.getByTestId('set-lang-en')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('set-lang-fr')).toBeEnabled()
  await expect(page.getByTestId('set-lang-ar')).toBeEnabled()
  await page.getByTestId('set-lang-en').click()
  await expect.poll(() => m.sent.find((s) => s.action === 'lang')?.body).toEqual({ lang: 'en' })
})

test('scan folders: counts, remove and add send the full list; projects stay', async ({ page }) => {
  const m = await open(page)
  const rows = page.getByTestId('set-folder')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('C:\\Code')
  await expect(rows.nth(0)).toContainText('2 projects found')
  await expect(rows.nth(1)).toContainText('1 project found')
  await rows.nth(1).getByTestId('set-folder-remove').click()
  await expect(rows).toHaveCount(1)
  expect(m.sent.find((s) => s.action === 'scan')?.body).toEqual({ folders: ['C:\\Code'] })
  await page.getByTestId('set-folder-add').click()
  await page.getByTestId('browse-use').click()
  await expect(rows).toHaveCount(2)
  expect(m.sent.filter((s) => s.action === 'scan').at(-1)?.body).toEqual({ folders: ['C:\\Code', 'E:\\New'] })
  await page.getByTestId('set-folder-remove').first().click()
  await page.getByTestId('set-folder-remove').first().click()
  await expect(page.getByTestId('set-folders-none')).toBeVisible()
})

test('updates: version line, Check now in the window, and the install button only when there is an update', async ({ page }) => {
  await open(page, { desktop: true, update: { enabled: true, available: true, current: '0.5.0', latest: '0.6.0', asset: { name: 'x.exe', size: 5 } } })
  await expect(page.getByTestId('set-version')).toContainText('v0.5.0 · build 61 · abc1234')
  await expect(page.getByTestId('set-update-line')).toContainText('Version 0.6.0 is ready.')
  await expect(page.getByTestId('set-apply')).toBeVisible()
  await page.getByTestId('set-check').click()
  await expect(page.getByTestId('set-update-line')).toHaveAttribute('data-step', 'available')
})

test('updates: up to date says so and has no install button; a plain browser says it can only check in the window', async ({ page }) => {
  await open(page, { desktop: true })
  await expect(page.getByTestId('set-update-line')).toContainText('You are up to date.')
  await expect(page.getByTestId('set-apply')).toHaveCount(0)
})

test('in a plain browser Check now explains where updates are checked', async ({ page }) => {
  await open(page)
  await page.getByTestId('set-check').click()
  await expect(page.getByTestId('set-update-line')).toContainText('only checked from the Repodeck window')
})

test('the engine is offline: the page says so instead of showing empty switches', async ({ page }) => {
  await page.goto('/?engine=http://127.0.0.1:1&token=' + TOKEN + '#/settings')
  await expect(page.getByTestId('settings-offline')).toBeVisible()
})

// ---------- Part 2: the real engine (port 4181) ----------
const REAL = 'http://127.0.0.1:4181'
const call = async (action: string, body: Record<string, unknown> = {}) => {
  const res = await fetch(`${REAL}/api/${action}`, { method: 'POST', headers: { 'X-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const json = (await res.json()) as Record<string, any>
  if (!res.ok) throw new Error(`${action}: ${json.error}`)
  return json
}

test.describe('real engine', () => {
  test.describe.configure({ mode: 'serial' })
  let root = ''
  test.beforeAll(async () => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'rd-set-')))
    const dir = join(root, 'setone')
    mkdirSync(dir)
    const r = spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: dir })
    if (r.status !== 0) throw new Error('git init failed')
    spawnSync('git', ['remote', 'add', 'origin', 'https://github.com/example/setone'], { cwd: dir })
    await call('scan', { folders: [] })
  })
  test.afterAll(async () => {
    await call('scan', { folders: [] })
    for (const r of ((await call('state')).repos as { path: string }[]).filter((x) => x.path.startsWith(root))) await call('remove-project', { path: r.path })
  })

  test('adding a folder finds its projects; removing the folder keeps them; the terminal choice is saved in the engine', async ({ page }) => {
    await page.goto(`/?engine=${REAL}&token=${TOKEN}#/settings`)
    await expect(page.getByTestId('set-folders-none')).toBeVisible()
    await page.getByTestId('set-folder-add').click()
    await page.getByTestId('browse-path').fill(root)
    await page.getByTestId('browse-go').click()
    await expect(page.getByTestId('browse-dialog')).toHaveAttribute('data-path', root)
    await page.getByTestId('browse-use').click()
    const row = page.getByTestId('set-folder').filter({ hasText: root })
    await expect(row).toContainText('1 project found')
    await page.getByTestId('set-terminal').selectOption('cmd')
    await expect.poll(async () => (await call('state')).terminal).toBe('cmd')
    await page.getByTestId('set-terminal').selectOption('auto')
    await row.getByTestId('set-folder-remove').click()
    await expect(page.getByTestId('set-folders-none')).toBeVisible()
    const after = (await call('state')).repos as { path: string }[]
    expect(after.some((x) => x.path.startsWith(root))).toBe(true) // the project is still listed
  })
})

// Patch 0067 (board: Settings). Default editor and the automatic update check.
test('default editor: VS Code at first; Cursor is saved at once; Another program asks for its path and Save sends it', async ({ page }) => {
  const m = await open(page)
  await expect(page.getByTestId('set-editor')).toHaveValue('code')
  await expect(page.getByTestId('set-editor-row')).toHaveCount(0)
  await page.getByTestId('set-editor').selectOption('cursor')
  await expect.poll(() => m.sent.find((s) => s.action === 'editor-choice')?.body).toEqual({ editor: 'cursor', editorPath: '' })
  await page.getByTestId('set-editor').selectOption('custom')
  await expect(page.getByTestId('set-editor-row')).toBeVisible()
  await expect(page.getByTestId('set-editor-save')).toBeDisabled() // no path yet, nothing was sent
  expect(m.sent.filter((s) => s.action === 'editor-choice')).toHaveLength(1)
  await page.getByTestId('set-editor-path').fill('C:\\Tools\\edit.exe')
  await page.getByTestId('set-editor-save').click()
  await expect.poll(() => m.sent.filter((s) => s.action === 'editor-choice').at(-1)?.body).toEqual({ editor: 'custom', editorPath: 'C:\\Tools\\edit.exe' })
  await expect(page.getByTestId('set-editor')).toHaveValue('custom')
})

test('a refused editor says why and keeps the old choice', async ({ page }) => {
  const m = await open(page)
  m.fail['editor-choice'] = 'the editor program was not found: C:\\x.exe'
  await page.getByTestId('set-editor').selectOption('cursor')
  await expect(page.getByTestId('settings-error')).toContainText('was not found')
  await expect(page.getByTestId('set-editor')).toHaveValue('code')
})

test('the Open button of a project is named after the chosen editor', async ({ page }) => {
  await open(page, { state: { editor: 'cursor' } })
  await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/projects`)
  await expect(page.getByTestId('panel-code')).toHaveText('Cursor')
})

test('automatic update check: on at first; switching it off is saved, and the window stops checking by itself', async ({ page }) => {
  const m = await open(page, { desktop: true })
  await expect(page.getByTestId('set-auto')).toBeChecked()
  await expect.poll(() => m.checks).toBeGreaterThan(0)
  await page.getByTestId('set-auto').click()
  await expect.poll(() => m.sent.find((s) => s.action === 'update-auto')?.body).toEqual({ all: false })
  await expect(page.getByTestId('set-auto')).not.toBeChecked()
  const before = m.checks
  await page.getByTestId('set-check').click() // Check now still works
  await expect.poll(() => m.checks).toBe(before + 1)
})

test('with automatic checks off the window does not check when it starts', async ({ page }) => {
  const m = await open(page, { desktop: true, state: { updateAuto: false } })
  await expect(page.getByTestId('set-auto')).not.toBeChecked()
  await page.waitForTimeout(800)
  expect(m.checks).toBe(0)
})
