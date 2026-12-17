import { test, expect } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
})

test('title bar shows the app title and the Build ID right after it', async ({ page }) => {
  const title = page.getByTestId('app-title')
  const chip = page.getByTestId('build-id')
  await expect(title).toHaveText('Repodeck')
  await expect(chip).toContainText(/^v\d+\.\d+\.\d+ · /)
  const [t, c] = [await title.boundingBox(), await chip.boundingBox()]
  expect(t && c).toBeTruthy()
  expect(c!.x).toBeGreaterThan(t!.x + t!.width - 1) // to the right of the title
  expect(c!.x - (t!.x + t!.width)).toBeLessThan(40) // and close to it
  expect(Math.abs(c!.y + c!.height / 2 - (t!.y + t!.height / 2))).toBeLessThan(4) // on the same line
})

test('Build ID comes from build.json', async ({ page }) => {
  await page.route('**/build.json', (r) => r.fulfill({ json: { buildId: 'v9.9.9 · build 7 · abc1234 · staging' } }))
  await page.reload()
  await expect(page.getByTestId('build-id')).toHaveText('v9.9.9 · build 7 · abc1234 · staging')
  await expect(page.getByTestId('staging-tag')).toBeVisible()
})

test('a stable Build ID has no staging tag', async ({ page }) => {
  await page.route('**/build.json', (r) => r.fulfill({ json: { buildId: 'v1.0.0 · build 90 · abc1234' } }))
  await page.reload()
  await expect(page.getByTestId('build-id')).toHaveText('v1.0.0 · build 90 · abc1234')
  await expect(page.getByTestId('staging-tag')).toHaveCount(0)
})

test('shows a fallback when build.json is missing', async ({ page }) => {
  await page.route('**/build.json', (r) => r.fulfill({ status: 404, body: 'nope' }))
  await page.reload()
  await expect(page.getByTestId('build-id')).toHaveText('dev build')
})

test('theme switches, applies the colours and is remembered', async ({ page }) => {
  const html = page.locator('html')
  await expect(html).toHaveAttribute('data-theme', 'dark')
  const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  await page.getByTestId('theme-toggle').click()
  await expect(html).toHaveAttribute('data-theme', 'light')
  const lightBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  expect(lightBg).not.toBe(darkBg)
  await page.reload()
  await expect(html).toHaveAttribute('data-theme', 'light')
  await expect(page.getByTestId('theme-toggle')).toHaveAttribute('aria-checked', 'true')
})

test('sidebar navigation changes the page and marks the current item', async ({ page }) => {
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard')
  for (const [label, sprint] of [['Projects', 'Sprint 4'], ['Git workspace', 'Sprint 5'], ['Accounts', 'Sprint 4'], ['Settings', 'Sprint 6'], ['Extensions', 'After 1.0'], ['About', 'Sprint 3']] as const) {
    await page.getByRole('button', { name: label, exact: true }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(label)
    await expect(page.getByRole('button', { name: label, exact: true })).toHaveAttribute('aria-current', 'page')
    // Accounts, Projects, Git workspace, Settings and About are real screens now, so they have no "Planned" pill; Extensions has its own Preview pill
    if (label === 'Accounts' || label === 'Projects' || label === 'Git workspace' || label === 'Settings' || label === 'About') await expect(page.getByTestId('planned')).toHaveCount(0)
    else if (label === 'Extensions') await expect(page.getByTestId('ext-preview')).toContainText('after 1.0')
    else await expect(page.getByTestId('planned')).toContainText(sprint)
  }
  await expect(page.getByRole('button', { name: 'Dashboard', exact: true })).not.toHaveAttribute('aria-current', 'page')
})

test('the page is kept in the address, so reload stays on it', async ({ page }) => {
  await page.getByRole('button', { name: 'Accounts' }).click()
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Accounts')
})

test('keyboard: Tab reaches the navigation and Enter opens a page', async ({ page }) => {
  await page.getByRole('button', { name: 'Dashboard', exact: true }).focus()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Projects', exact: true })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Projects')
})

test('works at the smallest supported window, no page scrollbar', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
  expect(overflow).toBe(false)
  await expect(page.getByTestId('build-id')).toBeVisible()
})

test('screenshots in both themes are taken for review', async ({ page }, info) => {
  await page.screenshot({ path: info.outputPath('shell-dark.png') })
  await page.getByTestId('theme-toggle').click()
  await page.waitForTimeout(300) // let the colour transition finish
  await page.screenshot({ path: info.outputPath('shell-light.png') })
})

test('window buttons do nothing in a browser and do not crash', async ({ page }) => {
  await page.getByTestId('win-min').click()
  await page.getByTestId('win-max').click()
  await page.getByTestId('win-close').click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard')
})

test('window buttons call the desktop window when it exists', async ({ page }) => {
  await page.addInitScript(() => {
    const calls: string[] = []
    ;(window as unknown as { __calls: string[] }).__calls = calls
    ;(window as unknown as { __TAURI__: unknown }).__TAURI__ = {
      window: {
        getCurrentWindow: () => ({
          minimize: async () => { calls.push('minimize') },
          toggleMaximize: async () => { calls.push('toggleMaximize') },
          close: async () => { calls.push('close') },
          startDragging: async () => { calls.push('startDragging') },
        }),
      },
    }
  })
  await page.reload()
  await page.getByTestId('win-min').click()
  await page.getByTestId('win-max').click()
  await page.getByTestId('win-close').click()
  const calls = await page.evaluate(() => (window as unknown as { __calls: string[] }).__calls)
  expect(calls).toEqual(['minimize', 'toggleMaximize', 'close'])
})

test('the title bar is a drag region but the buttons are not', async ({ page }) => {
  const has = (sel: string) => page.locator(sel).evaluate((el) => el.hasAttribute('data-tauri-drag-region'))
  expect(await has('header.titlebar')).toBe(true)
  expect(await has('[data-testid="win-close"]')).toBe(false)
})

test('the menu closes to icons, keeps working, and the choice is remembered', async ({ page }) => {
  const side = page.getByTestId('sidebar')
  await expect(side).toHaveAttribute('data-side', 'open')
  await expect(page.getByTestId('sidebar-toggle')).toHaveAttribute('aria-label', 'Close the menu')
  const wide = (await side.boundingBox())!.width
  await page.getByTestId('sidebar-toggle').click()
  await expect(side).toHaveAttribute('data-side', 'closed')
  await expect(page.getByTestId('sidebar-toggle')).toHaveAttribute('aria-label', 'Open the menu')
  await expect(page.getByTestId('sidebar-toggle')).toHaveAttribute('aria-expanded', 'false')
  await expect.poll(async () => (await side.boundingBox())!.width).toBeLessThan(wide / 2)
  // icons still work and keep their names
  await page.getByRole('button', { name: 'Projects', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Projects')
  await expect(page.getByRole('button', { name: 'Projects', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('button', { name: 'Projects', exact: true })).toHaveAttribute('title', 'Projects')
  await page.reload()
  await expect(side).toHaveAttribute('data-side', 'closed')
  await page.getByTestId('sidebar-toggle').click()
  await expect(side).toHaveAttribute('data-side', 'open')
  await expect(page.getByText('Dashboard', { exact: true }).first()).toBeVisible()
})

test('the theme button is a pill with the theme name, and an icon with a name when the menu is closed', async ({ page }) => {
  const btn = page.getByTestId('theme-toggle')
  await expect(btn).toHaveText('Dark')
  await expect(btn).toHaveAttribute('title', 'Switch to the light theme')
  await expect(btn.locator('svg')).toHaveCount(1)
  await page.getByTestId('sidebar-toggle').click()
  await expect(btn).toHaveText('')
  await btn.click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(btn).toHaveAttribute('title', 'Switch to the dark theme')
  await expect(btn).toHaveAttribute('aria-checked', 'true')
})

test('the engine status stays readable for screen readers when the menu is closed', async ({ page }) => {
  await page.getByTestId('sidebar-toggle').click()
  await expect(page.getByTestId('engine-status')).toContainText(/engine|connect|check/i)
})
