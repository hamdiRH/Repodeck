import { test, expect } from '@playwright/test'

// Patch 0069: Extensions (board: Extensions) and About (board: About and update). Real Go engine on port 4180, read-only.
const URL = (route: string) => `/?engine=http://127.0.0.1:4180&token=e2e-token-0123456789#/${route}`

test('Extensions shows the preview banner, three tabs and the eight planned cards with Install off', async ({ page }) => {
  await page.goto(URL('extensions'))
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Extensions')
  await expect(page.getByTestId('ext-preview')).toContainText('after 1.0')
  await expect(page.getByTestId('ext-banner')).toContainText('Nothing here installs yet')
  await expect(page.getByTestId('ext-tab-browse')).toHaveText('Browse (8)')
  await expect(page.getByTestId('ext-tab-installed')).toHaveText('Installed (0)')
  await expect(page.getByTestId('ext-card')).toHaveCount(8)
  const installs = page.getByTestId('ext-install')
  await expect(installs).toHaveCount(8)
  for (let i = 0; i < 8; i++) await expect(installs.nth(i)).toBeDisabled()
})

test('Extensions: Installed and Updates tabs say there is nothing, Browse comes back', async ({ page }) => {
  await page.goto(URL('extensions'))
  await page.getByTestId('ext-tab-installed').click()
  await expect(page.getByTestId('ext-empty')).toContainText('No extensions installed')
  await expect(page.getByTestId('ext-card')).toHaveCount(0)
  await page.getByTestId('ext-tab-updates').click()
  await expect(page.getByTestId('ext-empty')).toContainText('No updates')
  await page.getByTestId('ext-tab-browse').click()
  await expect(page.getByTestId('ext-card')).toHaveCount(8)
})

test('About shows version, build, channel and install type, and copies the build info', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto(URL('about'))
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('About')
  await expect(page.getByTestId('planned')).toHaveCount(0)
  await expect(page.getByTestId('about-version')).not.toHaveText('—')
  await expect(page.getByTestId('about-build')).not.toHaveText('')
  await expect(page.getByTestId('about-channel')).not.toHaveText('—')
  await expect(page.getByTestId('about-install')).toHaveText('Development or browser')
  await page.getByTestId('about-copy').click()
  await expect(page.getByTestId('about-note')).toContainText('Copied')
  const text = await page.evaluate(() => navigator.clipboard.readText())
  expect(text).toMatch(/^Repodeck \S+\nBuild: .+\nChannel: \S+\nInstall: Development or browser$/)
  await expect(page.getByTestId('about-notes')).toHaveAttribute('href', /github\.com\/hamdiRH\/Repodeck\/releases/)
})

test('About: the update card has a Check now button and a line', async ({ page }) => {
  await page.goto(URL('about'))
  await expect(page.getByTestId('about-update-line')).toBeVisible()
  await expect(page.getByTestId('about-check')).toBeVisible()
})
