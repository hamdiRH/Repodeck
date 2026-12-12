import { test, expect, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Browsing only reads, so this uses the read-only engine (port 4180). Pictures are answered by the test: GitHub is not reachable here.
const ENGINE = 'http://127.0.0.1:4180'
const TOKEN = 'e2e-token-0123456789'
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

const open = (page: Page, hash: string) => page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/${hash}`)

test('the folder chooser opens at the typed folder, walks into folders, goes up, and fills the scan list', async ({ page }) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'rd-browse-')))
  mkdirSync(join(root, 'Zeta'))
  mkdirSync(join(root, 'alpha', 'inner'), { recursive: true })
  writeFileSync(join(root, 'notes.txt'), 'x')
  await open(page, 'projects')
  await page.getByTestId('open-scan').click()
  await page.getByTestId('scan-input').fill(root)
  await page.getByTestId('scan-browse').click()
  const dlg = page.getByTestId('browse-dialog')
  await expect(dlg).toHaveAttribute('data-path', root)
  // folders only, sorted without caring about capitals; no files
  await expect(page.getByTestId('browse-dir')).toHaveText([/alpha/, /Zeta/])
  await expect(page.getByTestId('browse-file')).toHaveCount(0)
  await page.getByTestId('browse-dir').first().click()
  await expect(dlg).toHaveAttribute('data-path', join(root, 'alpha'))
  await page.getByTestId('browse-dir').first().click()
  await expect(dlg).toHaveAttribute('data-path', join(root, 'alpha', 'inner'))
  await expect(page.getByTestId('browse-empty')).toBeVisible()
  await page.getByTestId('browse-up').click()
  await expect(dlg).toHaveAttribute('data-path', join(root, 'alpha'))
  await expect(page.getByTestId('browse-selected')).toContainText(join(root, 'alpha'))
  await page.getByTestId('browse-use').click()
  await expect(dlg).toHaveCount(0)
  await expect(page.getByTestId('scan-folder').filter({ hasText: join(root, 'alpha') })).toHaveCount(1)
})

test('typing a path in the chooser works, a wrong path shows a message, Escape closes only the chooser', async ({ page }) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'rd-browse-')))
  mkdirSync(join(root, 'one'))
  await open(page, 'projects')
  await page.getByTestId('open-clone').click()
  await page.getByTestId('clone-browse').click()
  // wait for the first listing: it rewrites the path box when it arrives, which on a slow runner raced with fill()
  await expect(page.getByTestId('browse-list')).toHaveAttribute('aria-busy', 'false')
  await page.getByTestId('browse-path').fill(join(root, 'missing'))
  await page.getByTestId('browse-go').click()
  await expect(page.getByTestId('browse-error')).toContainText('folder not found')
  await page.getByTestId('browse-path').fill(root)
  await page.getByTestId('browse-path').press('Enter')
  await expect(page.getByTestId('browse-dir')).toHaveCount(1)
  await page.getByTestId('browse-dir').click()
  await page.getByTestId('browse-use').click()
  await expect(page.getByTestId('clone-dest')).toHaveValue(join(root, 'one'))
  await page.getByTestId('clone-browse').click()
  await expect(page.getByTestId('browse-dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('browse-dialog')).toHaveCount(0)
  await expect(page.getByTestId('clone-dialog')).toBeVisible()
})

test('with nothing typed the chooser lists the starting places, and Up from a top folder returns to them', async ({ page }) => {
  await open(page, 'projects')
  await page.getByTestId('open-clone').click()
  await page.getByTestId('clone-dest').fill('')
  await page.getByTestId('clone-browse').click()
  await expect(page.getByTestId('browse-dialog')).toHaveAttribute('data-path', '')
  await expect(page.getByTestId('browse-dir').first()).toContainText('Home')
  await expect(page.getByTestId('browse-use')).toBeDisabled()
  await expect(page.getByTestId('browse-up')).toBeDisabled()
  await page.getByTestId('browse-dir').last().click() // "/" on Linux, a drive on Windows
  await expect(page.getByTestId('browse-up')).toBeEnabled()
  await page.getByTestId('browse-up').click()
  await expect(page.getByTestId('browse-dialog')).toHaveAttribute('data-path', '')
})

test('the file chooser lists files, selects one, and fills the SSH key path', async ({ page }) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'rd-browse-')))
  mkdirSync(join(root, '.ssh'))
  writeFileSync(join(root, '.ssh', 'id_demo'), 'k')
  await page.route('**/api/state', (r) => r.fulfill({ json: { message: '', profiles: [], folders: [], scanDepth: 5 } }))
  await open(page, 'accounts')
  await page.getByTestId('add-account').click()
  await page.getByTestId('add-user').fill('bob')
  await page.getByTestId('method-ssh-existing').check()
  await page.getByTestId('add-continue').click()
  await page.getByTestId('ssh-path').fill(join(root, '.ssh', 'id_demo'))
  await page.getByTestId('ssh-browse').click()
  await expect(page.getByTestId('browse-dialog')).toHaveAttribute('data-path', join(root, '.ssh')) // opened where the file is
  await expect(page.getByTestId('browse-use')).toBeDisabled()
  await page.getByTestId('browse-file').click()
  await expect(page.getByTestId('browse-selected')).toContainText('id_demo')
  await page.getByTestId('browse-path').fill(root)
  await page.getByTestId('browse-go').click()
  await expect(page.getByTestId('browse-use')).toBeDisabled() // moving folders clears the selection
  await page.getByTestId('browse-dir').click()
  await page.getByTestId('browse-file').click()
  await page.getByTestId('browse-use').click()
  await expect(page.getByTestId('ssh-path')).toHaveValue(join(root, '.ssh', 'id_demo'))
})

test.describe('profile pictures', () => {
  const STATE = { message: '', profiles: [{ id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '#3b82f6' }, { id: 'a2', label: 'Work', username: 'bob-w', name: 'Bob', email: 'b@w.dev', sshKey: '', color: '' }], default: 'a1' }

  test('the GitHub picture covers the letter; where there is none, the letter stays', async ({ page }) => {
    const asked: string[] = []
    await page.route('**/api/state', (r) => r.fulfill({ json: STATE }))
    await page.route('**/avatar?**', async (r) => {
      const u = new URL(r.request().url())
      asked.push(`${u.searchParams.get('u')}|${u.searchParams.get('t')}`)
      if (u.searchParams.get('u') === 'bob') await r.fulfill({ contentType: 'image/png', body: PNG })
      else await r.fulfill({ status: 404, body: 'none' })
    })
    await open(page, 'accounts')
    const row = (id: string) => page.locator(`[data-testid="account-row"][data-account="${id}"]`)
    await expect(row('a1').getByTestId('avatar')).toHaveAttribute('data-picture', 'on')
    await expect(row('a1').locator('img')).toHaveCount(1)
    await expect(row('a2').getByTestId('avatar')).toHaveAttribute('data-picture', 'off') // 404: back to the letter
    await expect(row('a2').getByTestId('avatar')).toContainText('W')
    expect(asked).toContain(`bob|${TOKEN}`)
  })

  test('with the engine offline there is no picture request, only letters', async ({ page }) => {
    let requested = 0
    await page.route('**/avatar?**', (r) => { requested++; return r.abort() })
    await page.goto(`/?engine=http://127.0.0.1:1&token=${TOKEN}#/accounts`)
    await expect(page.getByTestId('engine-status')).not.toHaveAttribute('data-state', 'connected')
    expect(requested).toBe(0)
  })
})
