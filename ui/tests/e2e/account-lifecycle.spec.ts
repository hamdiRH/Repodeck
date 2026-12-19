import { test, expect, type Page } from '@playwright/test'

// These tests really save and delete accounts, so they use their own engine (port 4181, see playwright.config.ts)
// and run one after the other. Sign-in itself (browser, GitHub) is answered by the test, because it needs GitHub.
const ENGINE = 'http://127.0.0.1:4181'
const TOKEN = 'e2e-token-0123456789'
test.describe.configure({ mode: 'serial' })

const state = async () => (await (await fetch(`${ENGINE}/api/state`, { method: 'POST', headers: { 'X-Token': TOKEN, 'Content-Type': 'application/json' }, body: '{}' })).json()) as { profiles: { id: string; label: string; username: string; name: string; email: string; color: string; sshKey: string }[]; default: string }

async function addAccount(page: Page, o: { user: string; name: string; email?: string; label?: string; color?: number; asDefault?: boolean; noReply?: string; stopAtStep3?: boolean }) {
  await page.route('**/api/gh-login', (r) => r.fulfill({ json: { message: '' } }))
  await page.route('**/api/no-reply', (r) => r.fulfill(o.noReply ? { json: { email: o.noReply } } : { status: 400, json: { error: 'GitHub did not find that user' } }))
  await page.getByTestId('add-account').click()
  await page.getByTestId('add-user').fill(o.user)
  await page.getByTestId('method-gh').check()
  await page.getByTestId('add-continue').click()
  await page.getByTestId('signin-gh-done').click()
  await page.getByTestId('add-continue').click()
  await expect(page.getByTestId('add-dialog')).toHaveAttribute('data-step', '3')
  if (o.stopAtStep3) return
  if (o.color !== undefined) await page.getByTestId(`color-${o.color}`).check()
  if (o.label) await page.getByTestId('add-label').fill(o.label)
  await page.getByTestId('add-name').fill(o.name)
  if (o.email) await page.getByTestId('add-email').fill(o.email)
  if (o.noReply) { await page.getByTestId('no-reply').click(); await expect(page.getByTestId('add-email')).toHaveValue(o.noReply) }
  if (o.asDefault !== undefined) await page.getByTestId('make-default').setChecked(o.asDefault)
  await page.getByTestId('add-continue').click()
  await expect(page.getByTestId('add-dialog')).toHaveAttribute('data-step', '4')
}

/** Save, see the ready screen, press Finish (patch 0071: the dialog stays open until Finish). */
async function saveAndFinish(page: Page) {
  await page.getByTestId('add-save').click()
  await expect(page.getByTestId('add-ready')).toBeVisible()
  await page.getByTestId('add-finish').click()
}

test.beforeEach(async ({ page }) => {
  await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/accounts`)
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-state', 'connected')
})

test('1. the first account becomes the default, with its colour and identity saved', async ({ page }) => {
  await expect(page.getByTestId('accounts-empty')).toBeVisible()
  await addAccount(page, { user: 'alice-e2e', name: 'Alice', email: 'alice@example.com', color: 2 })
  await expect(page.getByTestId('review-default')).toHaveText('This will be your default account.') // nothing else exists yet
  await expect(page.getByTestId('review-identity')).toHaveText('Commits as Alice <alice@example.com>')
  await saveAndFinish(page)
  await expect(page.getByTestId('add-dialog')).toHaveCount(0)
  const row = page.getByTestId('account-row')
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('alice-e2e')
  await expect(row.getByTestId('default-badge')).toBeVisible()
  await expect(page.getByTestId('accounts-empty')).toHaveCount(0)
  const s = await state()
  expect(s.profiles).toHaveLength(1)
  expect(s.profiles[0]).toMatchObject({ username: 'alice-e2e', label: 'alice-e2e', name: 'Alice', email: 'alice@example.com', color: '#f472b6', sshKey: '' })
  expect(s.default).toBe(s.profiles[0]!.id)
})

test('2. a second account is not the default unless asked; the no-reply button fills the email', async ({ page }) => {
  await addAccount(page, { user: 'bob-e2e', name: 'Bob', label: 'Work', noReply: '12345+bob-e2e@users.noreply.github.com', asDefault: false })
  await expect(page.getByTestId('review-default')).toHaveText('Not the default account.')
  await saveAndFinish(page)
  await expect(page.getByTestId('add-dialog')).toHaveCount(0)
  const rows = page.getByTestId('account-row')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('alice-e2e') // the default stays first
  await expect(rows.nth(1)).toContainText('Work')
  await expect(rows.nth(1).getByTestId('default-badge')).toHaveCount(0)
  const s = await state()
  expect(s.profiles.find((p) => p.username === 'bob-e2e')).toMatchObject({ label: 'Work', email: '12345+bob-e2e@users.noreply.github.com' })
  expect(s.profiles.find((p) => p.id === s.default)?.username).toBe('alice-e2e')
})

test('2b. making the second account the default switches it for real, and Undo goes back', async ({ page }) => {
  const bob = page.getByTestId('account-row').filter({ hasText: 'Work' })
  await bob.getByTestId('account-select').click()
  await page.getByTestId('make-default-btn').click()
  await expect(page.getByTestId('accounts-note')).toContainText('Default account is now Work.')
  await expect(page.getByTestId('account-row').first()).toContainText('Work') // the default is listed first
  await expect(page.getByTestId('default-badge')).toHaveCount(1)
  const s = await state()
  expect(s.profiles.find((p) => p.id === s.default)?.username).toBe('bob-e2e')
  await page.getByTestId('undo-default').click()
  await expect(page.getByTestId('account-row').first()).toContainText('alice-e2e')
  const back = await state()
  expect(back.profiles.find((p) => p.id === back.default)?.username).toBe('alice-e2e')
})

test('2c. a real health check says there is no saved login (nothing is signed in on this machine)', async ({ page }) => {
  await page.getByTestId('check-all').click()
  const alice = page.getByTestId('account-row').filter({ hasText: 'alice-e2e' })
  await expect(alice.getByTestId('health-login')).toHaveText('No saved login. Sign in.')
  await expect(page.getByTestId('attention')).toHaveText('2 accounts need attention')
})

test('3. step 3 refuses a missing name or a bad email and says why; no-reply errors are shown', async ({ page }) => {
  await addAccount(page, { user: 'carol-e2e', name: '', stopAtStep3: true })
  await page.getByTestId('add-email').fill('not-an-email')
  await page.getByTestId('add-continue').click()
  await expect(page.getByTestId('identity-error')).toHaveText('Enter the name for your commits.')
  await page.getByTestId('add-name').fill('Carol')
  await page.getByTestId('add-continue').click()
  await expect(page.getByTestId('identity-error')).toContainText('Enter an email address')
  await page.getByTestId('no-reply').click()
  await expect(page.getByTestId('signin-error')).toContainText('GitHub did not find that user')
  await expect(page.getByTestId('add-dialog')).toHaveAttribute('data-step', '3')
  await page.getByTestId('add-cancel').click()
  expect((await state()).profiles).toHaveLength(2) // nothing saved
})

test('4. the engine refusing the save is shown, and nothing half-saved appears', async ({ page }) => {
  // an SSH key path that does not exist makes the real engine refuse the save
  await page.route('**/api/test-ssh', (r) => r.fulfill({ json: { message: 'SSH works' } }))
  await page.getByTestId('add-account').click()
  await page.getByTestId('add-user').fill('dave-e2e')
  await page.getByTestId('method-ssh-existing').check()
  await page.getByTestId('add-continue').click()
  await page.getByTestId('ssh-path').fill('/no/such/key')
  await page.getByTestId('signin-test-ssh').click()
  await page.getByTestId('add-continue').click()
  await page.getByTestId('add-name').fill('Dave')
  await page.getByTestId('add-email').fill('dave@example.com')
  await page.getByTestId('add-continue').click()
  await page.getByTestId('add-save').click()
  await expect(page.getByTestId('save-error')).toContainText('SSH key file not found')
  await expect(page.getByTestId('add-dialog')).toBeVisible()
  expect((await state()).profiles.map((p) => p.username)).not.toContain('dave-e2e')
})

test('5. removing asks first; "Keep it" changes nothing; removing the default leaves no default', async ({ page }) => {
  const alice = page.getByTestId('account-row').filter({ hasText: 'alice-e2e' })
  await alice.getByTestId('account-select').click()
  await page.getByTestId('account-remove').click()
  await expect(page.getByTestId('remove-dialog')).toContainText('Remove alice-e2e?')
  await expect(page.getByTestId('remove-dialog')).toContainText('Your sign-in stays in Windows')
  await page.getByTestId('remove-cancel').click()
  await expect(page.getByTestId('remove-dialog')).toHaveCount(0)
  expect((await state()).profiles).toHaveLength(2)
  await alice.getByTestId('account-select').click()
  await page.getByTestId('account-remove').click()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('remove-dialog')).toHaveCount(0)
  expect((await state()).profiles).toHaveLength(2)

  await alice.getByTestId('account-select').click()
  await page.getByTestId('account-remove').click()
  await page.getByTestId('remove-confirm').click()
  await expect(page.getByTestId('remove-dialog')).toHaveCount(0)
  await expect(page.getByTestId('account-row')).toHaveCount(1)
  await expect(page.getByTestId('account-row')).toContainText('Work')
  await expect(page.getByTestId('default-badge')).toHaveCount(0)
  const s = await state()
  expect(s.profiles.map((p) => p.username)).toEqual(['bob-e2e'])
})

test('6. removing the last account brings the empty state back', async ({ page }) => {
  await page.getByTestId('account-remove').click()
  await page.getByTestId('remove-confirm').click()
  await expect(page.getByTestId('accounts-empty')).toBeVisible()
  expect((await state()).profiles).toHaveLength(0)
})
