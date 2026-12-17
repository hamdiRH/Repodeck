import { test, expect, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Real scans of real folders, on the engine that other tests use for accounts (port 4181). Scans only add projects.
const ENGINE = 'http://127.0.0.1:4181'
const TOKEN = 'e2e-token-0123456789'
test.describe.configure({ mode: 'serial' })

const git = (cwd: string, ...args: string[]) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
}
/** A folder with a Git project that has a GitHub remote. */
function project(root: string, rel: string, remote = 'https://github.com/example/demo') {
  const dir = join(root, ...rel.split('/'))
  mkdirSync(dir, { recursive: true })
  git(dir, 'init', '-q')
  if (remote) git(dir, 'remote', 'add', 'origin', remote)
  return dir
}
const state = async () => (await (await fetch(`${ENGINE}/api/state`, { method: 'POST', headers: { 'X-Token': TOKEN, 'Content-Type': 'application/json' }, body: '{}' })).json()) as { repos: { path: string }[]; folders: string[]; scanDepth: number }

async function openScan(page: Page) {
  await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/projects`)
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-state', 'connected')
  await page.getByTestId('open-scan').click()
  await expect(page.getByTestId('scan-dialog')).toBeVisible()
}
/** The engine starts with the home folder in the list (a good first guess); tests start from an empty list. */
const clearFolders = async (page: Page) => {
  while ((await page.getByTestId('scan-folder').count()) > 0) await page.getByTestId('scan-folder').first().getByRole('button').click()
}
const addPath = async (page: Page, p: string) => { await page.getByTestId('scan-input').fill(p); await page.getByTestId('scan-add').click() }

test('1. the engine starts with the home folder in the list, and Scan needs a folder', async ({ page }) => {
  await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/projects`)
  await expect(page.getByTestId('projects-folders')).toContainText('Looking in 1 folder, up to')
  await page.getByTestId('open-scan').click()
  await expect(page.getByTestId('scan-folder')).toHaveCount(1)
  await expect(page.getByTestId('scan-start')).toBeEnabled()
  await clearFolders(page)
  await expect(page.getByTestId('scan-none')).toBeVisible()
  await expect(page.getByTestId('scan-start')).toBeDisabled()
  await page.getByTestId('scan-close').click()
  await expect(page.getByTestId('scan-dialog')).toHaveCount(0)
})

test('2. folder list: quotes cleaned, relative and repeated paths refused, remove works', async ({ page }) => {
  await openScan(page)
  await clearFolders(page)
  await addPath(page, 'code')
  await expect(page.getByTestId('scan-input-hint')).toContainText('full path')
  await addPath(page, '  "/tmp/scan-a"  ')
  await expect(page.getByTestId('scan-folder')).toHaveText(/\/tmp\/scan-a/)
  await expect(page.getByTestId('scan-input')).toHaveValue('')
  await addPath(page, '/tmp/scan-a/')
  await expect(page.getByTestId('scan-input-hint')).toContainText('already in the list')
  await expect(page.getByTestId('scan-folder')).toHaveCount(1)
  await page.getByTestId('scan-folder').getByRole('button').click()
  await expect(page.getByTestId('scan-folder')).toHaveCount(0)
  await expect(page.getByTestId('scan-start')).toBeDisabled()
})

test('3. a real scan finds only GitHub projects within the depth, and shows what is new', async ({ page }) => {
  const root = mkdtempSync(join(tmpdir(), 'rd-scan-'))
  const a = project(root, 'one')
  project(root, 'group/two')
  project(root, 'plain', '') // no remote
  project(root, 'lab', 'https://gitlab.com/example/demo') // not GitHub
  const before = (await state()).repos.length
  await openScan(page)
  await clearFolders(page)
  await addPath(page, root)
  await page.getByTestId('scan-depth').selectOption('1')
  await page.getByTestId('scan-start').click()
  await expect(page.getByTestId('scan-result')).toContainText(`1 new, ${before + 1} in the list`)
  await expect(page.getByTestId('scan-new')).toHaveText('one')
  expect((await state()).repos.map((r) => r.path)).toContain(a)

  // deeper: only the project that was out of reach is new
  await page.getByTestId('scan-depth').selectOption('2')
  await page.getByTestId('scan-start').click()
  await expect(page.getByTestId('scan-result')).toContainText(`1 new, ${before + 2} in the list`)
  await expect(page.getByTestId('scan-new')).toHaveText('two')
  // the same scan again finds nothing new
  await page.getByTestId('scan-start').click()
  await expect(page.getByTestId('scan-result')).toContainText(`0 new, ${before + 2} in the list`)
  await expect(page.getByTestId('scan-new')).toHaveCount(0)

  const s = await state()
  expect(s.folders).toEqual([root])
  expect(s.scanDepth).toBe(2) // remembered
  await page.getByTestId('scan-close').click()
  await expect(page.getByTestId('projects-count')).toHaveText(`${before + 2} projects`)
  await expect(page.getByTestId('projects-last')).toHaveText(`Last scan: 0 new, ${before + 2} in the list.`) // leading space is spacing only
  await expect(page.getByTestId('projects-folders')).toHaveText('Looking in 1 folder, up to 2 levels down.')
})

test('4. the dialog remembers the saved folders and depth when it opens again', async ({ page }) => {
  const s = await state()
  await openScan(page)
  await expect(page.getByTestId('scan-folder')).toHaveCount(s.folders.length)
  await expect(page.getByTestId('scan-depth')).toHaveValue(String(s.scanDepth))
})

test('5. a folder that does not exist is refused by the engine and the reason is shown', async ({ page }) => {
  await openScan(page)
  await clearFolders(page)
  await addPath(page, '/tmp/rd-no-such-folder-xyz')
  await page.getByTestId('scan-start').click()
  await expect(page.getByTestId('scan-error')).toContainText('folder not found')
  await expect(page.getByTestId('scan-result')).toHaveCount(0)
  await expect(page.getByTestId('scan-start')).toBeEnabled()
})

test('6. progress is shown while the scan runs, and the dialog cannot be closed then', async ({ page }) => {
  await page.route('**/api/scan-progress', (r) => r.fulfill({ json: { running: true, visited: 1234, found: 7, folder: '/tmp/big' } }))
  await page.route('**/api/scan', async (r) => {
    await new Promise((res) => setTimeout(res, 1200))
    await r.fulfill({ json: { message: '', added: 7, addedPaths: ['/tmp/big/p1', '/tmp/big/p2', '/tmp/big/p3', '/tmp/big/p4', '/tmp/big/p5', '/tmp/big/p6', '/tmp/big/p7'], repos: new Array(9).fill({ path: 'x' }), folders: ['/tmp/big'], profiles: [] } })
  })
  await openScan(page)
  await clearFolders(page)
  await addPath(page, '/tmp/big')
  await page.getByTestId('scan-start').click()
  await expect(page.getByTestId('scan-progress')).toContainText('Looking in /tmp/big')
  await expect(page.getByTestId('scan-progress')).toContainText('1,234 folders looked at, 7 projects found')
  await expect(page.getByTestId('scan-start')).toBeDisabled()
  await expect(page.getByTestId('scan-close')).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('scan-dialog')).toBeVisible()
  await expect(page.getByTestId('scan-result')).toContainText('7 new, 9 in the list', { timeout: 10_000 })
  await expect(page.getByTestId('scan-new')).toHaveCount(5)
  await expect(page.getByTestId('scan-result')).toContainText('and 2 more')
  await expect(page.getByTestId('scan-close')).toBeEnabled()
})

// Patch 0073: board Clone-scan. Per-folder state, a bar, the So far line and Stop, answered by the test.
test('7. every folder shows Waiting, Scanning or its count, with a bar, the current folder and the So far line', async ({ page }) => {
  await page.route('**/api/scan-progress', (r) => r.fulfill({ json: { running: true, visited: 900, found: 20, new: 2, folder: '/tmp/b2', path: '/tmp/b2/deep/app', stopped: false, rows: [{ folder: '/tmp/a1', state: 'done', found: 18 }, { folder: '/tmp/b2', state: 'scanning', found: 2 }, { folder: '/tmp/c3', state: 'waiting', found: 0 }] } }))
  await page.route('**/api/scan', async (r) => {
    await new Promise((res) => setTimeout(res, 1500))
    await r.fulfill({ json: { message: '', added: 2, addedPaths: ['/tmp/b2/x', '/tmp/b2/y'], repos: new Array(20).fill({ path: 'x' }), folders: ['/tmp/a1', '/tmp/b2', '/tmp/c3'], profiles: [] } })
  })
  await openScan(page)
  await clearFolders(page)
  for (const f of ['/tmp/a1', '/tmp/b2', '/tmp/c3']) await addPath(page, f)
  await page.getByTestId('scan-start').click()
  const pills = page.getByTestId('scan-row-pill')
  await expect(pills).toHaveText(['18 found', 'Scanning', 'Waiting'])
  await expect(page.getByTestId('scan-folder').nth(1)).toHaveAttribute('data-state', 'scanning')
  await expect(page.getByTestId('scan-bar')).toHaveAttribute('aria-valuenow', '50')
  await expect(page.getByTestId('scan-path')).toHaveText('/tmp/b2/deep/app')
  await expect(page.getByTestId('scan-sofar')).toContainText('So far: 20 Git folders found, 2 not in Repodeck yet.')
  await expect(page.getByTestId('scan-result')).toContainText('2 new, 20 in the list', { timeout: 10_000 })
})

test('8. Stop asks the engine to stop, and the result says it ended early', async ({ page }) => {
  let stopped = 0
  await page.route('**/api/scan-progress', (r) => r.fulfill({ json: { running: true, visited: 10, found: 1, new: 1, folder: '/tmp/a1', path: '', rows: [{ folder: '/tmp/a1', state: 'scanning', found: 1 }] } }))
  await page.route('**/api/scan-stop', async (r) => { stopped++; await r.fulfill({ json: {} }) })
  await page.route('**/api/scan', async (r) => {
    await expect.poll(() => stopped, { timeout: 8000 }).toBe(1)
    await r.fulfill({ json: { message: '', added: 1, addedPaths: ['/tmp/a1/x'], repos: [{ path: 'x' }], folders: ['/tmp/a1'], profiles: [], stopped: true } })
  })
  await openScan(page)
  await clearFolders(page)
  await addPath(page, '/tmp/a1')
  await expect(page.getByTestId('scan-stop')).toHaveCount(0)
  await page.getByTestId('scan-start').click()
  await page.getByTestId('scan-stop').click()
  await expect(page.getByTestId('scan-stopped')).toContainText('Stopped early')
  await expect(page.getByTestId('scan-stop')).toHaveCount(0)
  expect(stopped).toBe(1)
})
