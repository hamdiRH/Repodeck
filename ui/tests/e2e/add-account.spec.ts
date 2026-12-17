import { test, expect, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'

const ENGINE = 'http://127.0.0.1:4180'
const TOKEN = 'e2e-token-0123456789'
const hasKeygen = spawnSync('ssh-keygen', ['-?'], { stdio: 'ignore' }).error === undefined

type Sent = { url: string; token: string | undefined; body: Record<string, unknown> }

/** Opens Accounts and the dialog. Sign-in steps that need a browser or GitHub are answered by the test; keygen is real. */
async function open(page: Page, opts: { existing?: string[]; mock?: Record<string, Record<string, unknown> | { error: string }> } = {}) {
  const sent: Sent[] = []
  if (opts.existing) {
    const profiles = opts.existing.map((u, i) => ({ id: `a${i}`, label: u, username: u, name: u, email: `${u}@x.dev`, sshKey: '', color: '' }))
    await page.route('**/api/state', (r) => r.fulfill({ json: { message: '', profiles } }))
  }
  for (const [action, answer] of Object.entries(opts.mock ?? {})) {
    await page.route(`**/api/${action}`, async (r) => {
      sent.push({ url: r.request().url(), token: r.request().headers()['x-token'], body: r.request().postDataJSON() })
      if ('error' in answer) await r.fulfill({ status: 400, json: answer })
      else await r.fulfill({ json: answer })
    })
  }
  await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/accounts`)
  await page.getByTestId('add-account').click()
  await expect(page.getByTestId('add-dialog')).toBeVisible()
  return sent
}
const step1 = async (page: Page, user: string, method: string) => {
  await page.getByTestId('add-user').fill(user)
  await page.getByTestId(`method-${method}`).check()
  await page.getByTestId('add-continue').click()
  await expect(page.getByTestId('add-dialog')).toHaveAttribute('data-step', '2')
}

test('step 1 asks for a user name and a method; Continue waits for both', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('add-step')).toHaveText('Step 1 of 4')
  await expect(page.getByTestId('add-continue')).toBeDisabled()
  await page.getByTestId('add-user').fill('bob@example.com')
  await expect(page.getByTestId('add-user-hint')).toContainText('Use only letters')
  await page.getByTestId('add-user').fill('bob')
  await expect(page.getByTestId('add-continue')).toBeDisabled() // no method yet
  await expect(page.getByTestId('add-user-hint')).toContainText('not your email')
  for (const m of ['browser', 'gh', 'ssh-new', 'ssh-existing']) await expect(page.getByTestId(`method-${m}`)).toBeVisible()
  await page.getByTestId('method-gh').check()
  await expect(page.getByTestId('add-continue')).toBeEnabled()
})

test('an account that is already added is refused', async ({ page }) => {
  await open(page, { existing: ['Bob'] })
  await page.getByTestId('add-user').fill('bob')
  await page.getByTestId('method-browser').check()
  await expect(page.getByTestId('add-user-hint')).toHaveText('This account is already in Repodeck.')
  await expect(page.getByTestId('add-continue')).toBeDisabled()
})

test('Escape and Cancel close the dialog and nothing was sent to the engine', async ({ page }) => {
  const posts: string[] = []
  page.on('request', (r) => { if (r.method() === 'POST') posts.push(r.url().replace(ENGINE, '')) })
  await open(page)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('add-dialog')).toHaveCount(0)
  await page.getByTestId('add-account').click()
  await page.getByTestId('add-cancel').click()
  await expect(page.getByTestId('add-dialog')).toHaveCount(0)
  expect(posts.filter((p) => p !== '/api/state' && p !== '/api/notices' && p !== '/api/dashboard-info')).toEqual([])
})

test('browser sign-in: login, then check; the requests carry the user name and no account id', async ({ page }) => {
  const sent = await open(page, { mock: { login: { message: 'Sign-in finished' }, verify: { message: 'GitHub confirms the saved login is bob' } } })
  await step1(page, ' bob ', 'browser')
  await expect(page.getByTestId('add-continue')).toBeDisabled()
  await page.getByTestId('signin-browser').click()
  await page.getByTestId('signin-check').click()
  await expect(page.getByTestId('signin-ok')).toHaveText('Signed in as bob.')
  expect(sent.map((s) => new URL(s.url).pathname)).toEqual(['/api/login', '/api/verify'])
  for (const s of sent) {
    expect(s.token).toBe(TOKEN)
    expect(s.body).toEqual({ profile: { username: 'bob', sshKey: '' } })
  }
  await page.getByTestId('add-continue').click()
  await expect(page.getByTestId('identity')).toBeVisible()
  // the list behind the dialog was not wiped by the message-only answers
  await expect(page.getByTestId('main')).toHaveAttribute('data-accounts', '0')
})

test('a failed check shows the reason and does not unlock Continue', async ({ page }) => {
  await open(page, { mock: { verify: { error: 'no saved login for bob' } } })
  await step1(page, 'bob', 'browser')
  await page.getByTestId('signin-check').click()
  await expect(page.getByTestId('signin-error')).toContainText('no saved login for bob')
  await expect(page.getByTestId('add-continue')).toBeDisabled()
})

test('GitHub CLI: open the sign-in, then confirm', async ({ page }) => {
  const sent = await open(page, { mock: { 'gh-login': { message: 'Finish in the terminal window' } } })
  await step1(page, 'bob', 'gh')
  await page.getByTestId('signin-gh').click()
  await page.getByTestId('signin-gh-done').click()
  await expect(page.getByTestId('signin-ok')).toBeVisible()
  expect(sent).toHaveLength(1)
  await expect(page.getByTestId('add-continue')).toBeEnabled()
})

test('existing SSH key: the test needs a path, and success unlocks Continue', async ({ page }) => {
  const sent = await open(page, { mock: { 'test-ssh': { message: 'SSH works for bob' } } })
  await step1(page, 'bob', 'ssh-existing')
  await expect(page.getByTestId('signin-test-ssh')).toBeDisabled()
  await page.getByTestId('ssh-path').fill('C:\\Users\\bob\\.ssh\\id_ed25519')
  await page.getByTestId('signin-test-ssh').click()
  await expect(page.getByTestId('signin-ok')).toHaveText('SSH works for bob.')
  expect(sent[0]!.body).toEqual({ profile: { username: 'bob', sshKey: 'C:\\Users\\bob\\.ssh\\id_ed25519' } })
  // editing the path means the old success no longer counts
  await page.getByTestId('ssh-path').fill('C:\\other')
  await expect(page.getByTestId('signin-ok')).toHaveCount(0)
  await expect(page.getByTestId('add-continue')).toBeDisabled()
})

test('going back and changing the user name starts the sign-in over', async ({ page }) => {
  await open(page, { mock: { 'gh-login': { message: '' } } })
  await step1(page, 'bob', 'gh')
  await page.getByTestId('signin-gh-done').click()
  await expect(page.getByTestId('add-continue')).toBeEnabled()
  await page.getByTestId('add-back').click()
  await page.getByTestId('add-user').fill('robert')
  await page.getByTestId('add-continue').click()
  await expect(page.getByTestId('signin-ok')).toHaveCount(0)
  await expect(page.getByTestId('add-continue')).toBeDisabled()
})

test('new SSH key: the real engine makes the key and saves no account', async ({ page }) => {
  test.skip(!hasKeygen, 'ssh-keygen is not installed on this machine')
  test.setTimeout(90_000) // the real SSH test may wait for the network
  const user = `e2e-key-${Date.now().toString(36)}`
  await open(page)
  await step1(page, user, 'ssh-new')
  await page.getByTestId('signin-keygen').click()
  await expect(page.getByTestId('public-key')).toHaveValue(/^ssh-ed25519 /)
  await expect(page.getByTestId('copy-key')).toBeVisible()
  await expect(page.getByTestId('add-continue')).toBeDisabled() // not tested yet
  // GitHub does not know the key, so the real test fails and says why
  await page.getByTestId('signin-test-ssh').click()
  await expect(page.getByTestId('signin-error')).toBeVisible({ timeout: 40_000 })
  await expect(page.getByTestId('add-continue')).toBeDisabled()
  const state = await (await fetch(`${ENGINE}/api/state`, { method: 'POST', headers: { 'X-Token': TOKEN, 'Content-Type': 'application/json' }, body: '{}' })).json()
  expect(state.profiles).toHaveLength(0)
})

test('the real engine refuses a bad user name before running anything', async () => {
  const res = await fetch(`${ENGINE}/api/login`, { method: 'POST', headers: { 'X-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ profile: { username: '--force' } }) })
  expect(res.status).toBeGreaterThanOrEqual(400)
  expect((await res.json()).error).toContain('GitHub username')
})
