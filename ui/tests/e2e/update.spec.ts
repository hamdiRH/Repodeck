import { test, expect, type Page } from '@playwright/test'

// The real Go engine runs headless (dev build), so it answers "updates are off". For the update card the engine
// answers are replaced here, and a small stand-in for the desktop window records what the page asks it to do.
const ENGINE = 'http://127.0.0.1:4180'
const TOKEN = 'e2e-token-0123456789'
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, GET, OPTIONS' }

async function desktop(page: Page, kind = 'setup') {
  await page.addInitScript(({ engine, token, kind }) => {
    const w = window as unknown as { __TAURI__: unknown; __installed: unknown[] }
    w.__installed = []
    w.__TAURI__ = {
      core: {
        invoke: async (cmd: string, args?: unknown) => {
          if (cmd === 'engine_info') return JSON.stringify({ baseUrl: engine, token, kind })
          if (cmd === 'install_update') { w.__installed.push(args); return }
          throw new Error('unknown command ' + cmd)
        },
      },
    }
  }, { engine: ENGINE, token: TOKEN, kind })
}

async function answer(page: Page, name: string, status: number, body: unknown, seen?: unknown[]) {
  await page.route(`${ENGINE}/api/${name}`, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    seen?.push(route.request().postDataJSON())
    return route.fulfill({ status, headers: CORS, json: body })
  })
}

const NEWER = { enabled: true, available: true, current: '0.2.0', latest: '0.3.0', notes: 'Faster', asset: { name: 'Repodeck-Setup-v0.3.0-build60-abcdef1.exe', size: 5 } }

test('a dev engine says updates are off, so no card shows', async ({ page }) => {
  await desktop(page)
  await page.goto('/')
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-state', 'connected')
  await expect(page.getByTestId('update-card')).toHaveCount(0)
})

test('an available update shows a card, and one click downloads then installs that file', async ({ page }) => {
  const seen: unknown[] = []
  await desktop(page, 'setup')
  await answer(page, 'update-check', 200, NEWER, seen)
  const path = 'C:\\data\\updates\\Repodeck-Setup-v0.3.0-build60-abcdef1.exe'
  await answer(page, 'update-download', 200, { path, version: '0.3.0' }, seen)
  await page.goto('/')
  const card = page.getByTestId('update-card')
  await expect(card).toContainText('Update available')
  await expect(card).toContainText('0.3.0')
  expect(seen).toEqual([{ kind: 'setup' }]) // only a check so far: nothing is downloaded without a click
  await page.getByTestId('update-apply').click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { __installed: unknown[] }).__installed)).toEqual([{ path }])
  expect(seen).toEqual([{ kind: 'setup' }, { kind: 'setup' }]) // the download call carries only the kind
})

test('the Portable install asks for the portable file', async ({ page }) => {
  const seen: unknown[] = []
  await desktop(page, 'portable')
  await answer(page, 'update-check', 200, NEWER, seen)
  await page.goto('/')
  await expect(page.getByTestId('update-card')).toContainText('Update available')
  expect(seen).toEqual([{ kind: 'portable' }])
})

test('no card when the version is current, when updates are off, or when the check fails', async ({ page }) => {
  await desktop(page)
  await answer(page, 'update-check', 200, { enabled: true, available: false, current: '0.3.0', latest: '0.3.0' })
  await page.goto('/')
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-state', 'connected')
  await expect(page.getByTestId('update-card')).toHaveCount(0)
  await page.unroute(`${ENGINE}/api/update-check`)
  await answer(page, 'update-check', 200, { enabled: false, reason: 'Updates are not switched on in this build yet.', current: '0.2.0' })
  await page.reload()
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-state', 'connected')
  await expect(page.getByTestId('update-card')).toHaveCount(0)
  await page.unroute(`${ENGINE}/api/update-check`)
  await answer(page, 'update-check', 200, { enabled: true, failed: true, reason: 'cannot reach the update server', current: '0.2.0' })
  await page.reload()
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-state', 'connected')
  await expect(page.getByTestId('update-card')).toHaveCount(0)
})

test('a download that fails shows why and offers to try again, without installing', async ({ page }) => {
  await desktop(page)
  await answer(page, 'update-check', 200, NEWER)
  await answer(page, 'update-download', 400, { error: 'the downloaded file does not match its signed checksum and was deleted' })
  await page.goto('/')
  await page.getByTestId('update-apply').click()
  await expect(page.getByTestId('update-error')).toContainText('signed checksum')
  await expect(page.getByTestId('update-apply')).toHaveText('Try again')
  expect(await page.evaluate(() => (window as unknown as { __installed: unknown[] }).__installed)).toEqual([])
})

test('in a normal browser there is no update card at all', async ({ page }) => {
  await page.goto(`/?engine=${ENGINE}&token=${TOKEN}`)
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-state', 'connected')
  await expect(page.getByTestId('update-card')).toHaveCount(0)
})
