import { test, expect, type Page } from '@playwright/test'

const ENGINE = 'http://127.0.0.1:4180'
const TOKEN = 'e2e-token-0123456789'

const PROFILES = [
  { id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '' },
  { id: 'a2', label: 'Work', username: 'bob-work', name: 'Bob', email: 'b@w.dev', sshKey: 'C:\\k', color: '' },
  { id: 'a3', label: 'Old', username: 'bob-old', name: 'Bob', email: 'b@o.dev', sshKey: '', color: '' },
]

type Answer = Record<string, unknown> | { error: string }
/** The engine's sign-in tools need GitHub, so the answers are given by the test. The list itself is a real-shaped state. */
async function open(page: Page, answers: Record<string, Answer | ((body: Record<string, unknown>) => Answer)>, profiles = PROFILES) {
  const sent: Record<string, Record<string, unknown>[]> = {}
  await page.route('**/api/state', (r) => r.fulfill({ json: { message: '', profiles, default: 'a1' } }))
  for (const [action, answer] of Object.entries(answers)) {
    await page.route(`**/api/${action}`, async (r) => {
      const body = (r.request().postDataJSON() ?? {}) as Record<string, unknown>
      ;(sent[action] ??= []).push(body)
      const a = typeof answer === 'function' ? answer(body) : answer
      if ('error' in a) await r.fulfill({ status: 400, json: a })
      else await r.fulfill({ json: a })
    })
  }
  await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/accounts`)
  await expect(page.getByTestId('account-row')).toHaveCount(profiles.length)
  return sent
}
const row = (page: Page, id: string) => page.locator(`[data-testid="account-row"][data-account="${id}"]`)
/** The buttons live in the panel on the right: choose the account first. */
const pick = async (page: Page, id: string) => { await row(page, id).getByTestId('account-select').click(); await expect(page.getByTestId('account-panel')).toHaveAttribute('data-account', id) }

test('on opening, each account\'s login is checked and shown (ok, expired, missing)', async ({ page }) => {
  const sent = await open(page, {
    status: { gcm: ['bob', 'bob-old'], gcmAvailable: true, ghInstalled: false, gh: {} },
    verify: (b) => (b.id === 'a3' ? { error: 'the saved login has expired, sign out and sign in again' } : { message: 'ok' }),
  })
  await expect(row(page, 'a1').getByTestId('health-login')).toHaveText('Signed in')
  await expect(row(page, 'a3').getByTestId('health-login')).toHaveText('Login expired. Sign in again.')
  await expect(row(page, 'a3').getByTestId('health')).toHaveAttribute('data-level', 'bad')
  // a2 has no saved login but has an SSH key: uses SSH only, the key is not tested until asked
  await expect(row(page, 'a2').getByTestId('health-login')).toHaveText('Uses SSH only')
  await expect(row(page, 'a2').getByTestId('health-ssh')).toHaveText('SSH key not tested yet')
  expect(sent['verify']!.map((b) => b.id).sort()).toEqual(['a1', 'a3'])
  expect(sent['test-ssh']).toBeUndefined()
  await expect(page.getByTestId('attention')).toHaveText('1 account needs attention')
})

test('no saved login is a warning and offers "Sign in again"', async ({ page }) => {
  const sent = await open(page, { status: { gcm: [], gcmAvailable: true, gh: {} }, login: { message: 'Sign-in finished' } })
  await expect(row(page, 'a1').getByTestId('health-login')).toHaveText('No saved login. Sign in.')
  await expect(row(page, 'a1').getByTestId('health')).toHaveAttribute('data-level', 'warn')
  await expect(page.getByTestId('attention')).toHaveText('2 accounts need attention') // a1 and a3; a2 uses SSH
  await pick(page, 'a2')
  await expect(page.getByTestId('sign-in-again')).toHaveCount(0)
  await pick(page, 'a1')
  await page.getByTestId('sign-in-again').click()
  await expect.poll(() => sent['login']?.length).toBe(1)
  expect(sent['login']![0]).toEqual({ id: 'a1' })
})

test('Check on a row also tests its SSH key; a failure is shown with the reason', async ({ page }) => {
  const sent = await open(page, { status: { gcm: ['bob', 'bob-work', 'bob-old'], gcmAvailable: true, gh: {} }, verify: { message: 'ok' }, 'test-ssh': { error: 'SSH check failed:\nPermission denied (publickey)' } })
  await expect(row(page, 'a2').getByTestId('health-login')).toHaveText('Signed in')
  expect(sent['test-ssh']).toBeUndefined()
  await pick(page, 'a2')
  await page.getByTestId('account-check').click()
  await expect(row(page, 'a2').getByTestId('health-ssh')).toHaveText('SSH key does not work')
  await expect(row(page, 'a2').getByTestId('health')).toHaveAttribute('data-level', 'bad')
  await expect(row(page, 'a2').getByTestId('health')).toHaveAttribute('title', /Permission denied/)
  expect(sent['test-ssh']).toEqual([{ id: 'a2' }])
  await expect(page.getByTestId('attention')).toHaveText('1 account needs attention')
})

test('GitHub unreachable is "unknown", not an error, and Check all re-checks every account', async ({ page }) => {
  let offline = true
  const sent = await open(page, { status: { gcm: ['bob', 'bob-work', 'bob-old'], gcmAvailable: true, gh: {} }, verify: () => (offline ? { error: 'could not reach GitHub: dial tcp' } : { message: 'ok' }), 'test-ssh': { message: 'ok' } })
  await expect(row(page, 'a1').getByTestId('health-login')).toHaveText('Could not reach GitHub')
  await expect(row(page, 'a1').getByTestId('health')).toHaveAttribute('data-level', 'unknown')
  await expect(page.getByTestId('attention')).toHaveCount(0)
  offline = false
  await page.getByTestId('check-all').click()
  await expect(row(page, 'a1').getByTestId('health-login')).toHaveText('Signed in')
  await expect(row(page, 'a2').getByTestId('health-ssh')).toHaveText('SSH key works')
  expect(sent['test-ssh']).toEqual([{ id: 'a2' }])
})

test('GitHub CLI logins count as signed in', async ({ page }) => {
  await open(page, { status: { gcm: [], gcmAvailable: false, ghInstalled: true, gh: { bob: true } } })
  await expect(row(page, 'a1').getByTestId('health-login')).toHaveText('Signed in with GitHub CLI')
})

test('Make default asks for the switch and Undo goes back', async ({ page }) => {
  let current = 'a1'
  const sent = await open(page, { status: { gcm: ['bob', 'bob-work', 'bob-old'], gcmAvailable: true, gh: {} }, verify: { message: 'ok' } })
  await page.unroute('**/api/state')
  await page.route('**/api/state', (r) => r.fulfill({ json: { message: '', profiles: PROFILES, default: current } }))
  await page.route('**/api/default', async (r) => {
    const body = r.request().postDataJSON() as { id: string }
    ;(sent['default'] ??= []).push(body)
    current = body.id
    await r.fulfill({ json: { message: 'Default account is now x (GitHub CLI switched too)', profiles: PROFILES, default: current } })
  })
  await expect(row(page, 'a1').getByTestId('default-badge')).toBeVisible()
  await expect(page.getByTestId('make-default-btn')).toHaveCount(0) // a1 is the default and is shown first
  await pick(page, 'a3')
  await page.getByTestId('make-default-btn').click()
  await expect(page.getByTestId('accounts-note')).toHaveText(/Default account is now Old\. GitHub CLI switched too\./)
  await expect(page.locator('[data-default="true"]')).toHaveAttribute('data-account', 'a3')
  await page.getByTestId('undo-default').click()
  await expect(page.locator('[data-default="true"]')).toHaveAttribute('data-account', 'a1')
  expect(sent['default']).toEqual([{ id: 'a3' }, { id: 'a1' }])
})

test('a refused switch is shown and nothing changes', async ({ page }) => {
  await open(page, { status: { gcm: [], gcmAvailable: true, gh: {} }, default: { error: 'account not found' } })
  await pick(page, 'a3')
  await page.getByTestId('make-default-btn').click()
  await expect(page.getByTestId('accounts-note')).toContainText('Did not work: account not found')
  await expect(page.locator('[data-default="true"]')).toHaveAttribute('data-account', 'a1')
  await expect(page.getByTestId('undo-default')).toHaveCount(0)
})
