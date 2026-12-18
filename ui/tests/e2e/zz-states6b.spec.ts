import { test, expect, type Page } from '@playwright/test'

// Patch 0074: state cards (board: States): "Git was not found" and "wrong account". The engine on port 4180 is answered by the test.
const ENGINE = 'http://127.0.0.1:4180'
const TOKEN = 'e2e-token-0123456789'
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, GET, OPTIONS' }
const ACCOUNTS = [
  { id: 'a1', label: 'Personal', username: 'hamdiRH', name: 'H', email: 'h@x.dev', sshKey: '', color: '#2D6BE0' },
  { id: 'a2', label: 'Work', username: 'acme-work', name: 'H', email: 'h@w.dev', sshKey: '', color: '#22d3ee' },
]
const proj = { path: 'C:\\code\\billing', name: 'billing', github: 'acme-work/billing', ssh: false, account: '', warnings: [], missing: false }
const view = { view: { branch: 'main', upstream: 'origin/main', head: 'a'.repeat(40), ahead: 1, behind: 0, operation: '', width: 1, more: false, refs: [], stashes: [], changes: [], commits: [{ hash: 'a'.repeat(40), parents: [], author: 'h', email: 'h@x.dev', date: new Date().toISOString(), refs: ['HEAD -> refs/heads/main'], subject: 'First', col: 0, lines: [] }] } }

type Mock = { state: Record<string, any>; sent: { action: string; body: any }[]; pushes: number }

async function open(page: Page, hash: string, state: Record<string, unknown> = {}, pushAnswers: Record<string, unknown>[] = []): Promise<Mock> {
  const m: Mock = { sent: [], pushes: 0, state: { profiles: ACCOUNTS, default: 'a1', folders: ['C:\\code'], repos: [proj], version: '0.5.0', welcome: true, gitFound: true, ...state } }
  await page.route(`${ENGINE}/api/**`, async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const action = req.url().split('/api/')[1]!
    const body = req.postDataJSON() ?? {}
    if (action === 'state') return route.fulfill({ headers: CORS, json: m.state })
    if (action === 'git-status') return route.fulfill({ headers: CORS, json: { git: {} } })
    if (action === 'git-view') return route.fulfill({ headers: CORS, json: view })
    if (action === 'git-sync') { m.pushes++; return route.fulfill({ headers: CORS, json: pushAnswers.shift() ?? { message: 'Pushed' } }) }
    if (['status', 'dashboard-info', 'update-check', 'notices', 'verify'].includes(action)) return route.fulfill({ headers: CORS, json: {} })
    m.sent.push({ action, body })
    if (action === 'git-exe') {
      if (body.exe === 'C:\\bad\\notgit.exe') return route.fulfill({ status: 400, headers: CORS, json: { error: 'that file is not Git: it did not answer "git version"' } })
      m.state.gitFound = true; m.state.gitExe = body.exe
    }
    if (action === 'assign') m.state.repos = m.state.repos.map((r: any) => (r.path === body.path ? { ...r, account: body.id } : r))
    if (action === 'browse') return route.fulfill({ headers: CORS, json: { path: 'C:\\Program Files\\Git\\cmd', parent: 'C:\\Program Files\\Git', entries: [{ name: 'git.exe', path: 'C:\\Program Files\\Git\\cmd\\git.exe', dir: false }, { name: 'notgit.exe', path: 'C:\\bad\\notgit.exe', dir: false }], roots: false, truncated: false } })
    return route.fulfill({ headers: CORS, json: m.state })
  })
  await page.goto(`/?engine=${ENGINE}&token=${TOKEN}${hash}`)
  return m
}

test('no card when Git is found', async ({ page }) => {
  await open(page, '#/dashboard')
  await expect(page.getByTestId('main')).toBeVisible()
  await expect(page.getByTestId('git-missing')).toHaveCount(0)
})

test('Git was not found: the card shows on every page with Choose git.exe, Download Git and details', async ({ page }) => {
  await open(page, '#/dashboard', { gitFound: false })
  const card = page.getByTestId('git-missing')
  await expect(card).toContainText('Git was not found')
  await expect(card).toContainText('Error · blocking')
  await expect(card).toContainText('It looked in your PATH')
  await expect(page.getByTestId('git-download')).toHaveAttribute('href', 'https://git-scm.com/download/win')
  await expect(page.getByTestId('git-details')).toHaveCount(0)
  await page.getByTestId('git-details-btn').click()
  await expect(page.getByTestId('git-details')).toContainText('git --version')
  await page.getByRole('button', { name: 'Accounts', exact: true }).click()
  await expect(page.getByTestId('git-missing')).toBeVisible()
})

test('Choose git.exe sends the file to the engine; the card goes away when Git is found', async ({ page }) => {
  const m = await open(page, '#/dashboard', { gitFound: false })
  await page.getByTestId('git-choose').click()
  await page.locator('[data-testid="browse-file"][data-path$="git.exe"]').first().click()
  await page.getByTestId('browse-use').click()
  await expect(page.getByTestId('git-missing')).toHaveCount(0)
  expect(m.sent.find((s) => s.action === 'git-exe')?.body).toEqual({ exe: 'C:\\Program Files\\Git\\cmd\\git.exe' })
})

test('Choose git.exe: a file that is not Git is refused with the reason and the card stays', async ({ page }) => {
  await open(page, '#/dashboard', { gitFound: false })
  await page.getByTestId('git-choose').click()
  await page.locator('[data-testid="browse-file"][data-path$="notgit.exe"]').click()
  await page.getByTestId('browse-use').click()
  await expect(page.getByTestId('git-error')).toContainText('not Git')
  await expect(page.getByTestId('git-missing')).toBeVisible()
})

const REFUSED = { problem: { title: 'GitHub refused access', help: 'The signed-in account may be wrong.', details: 'remote: Permission to acme-work/billing.git denied to hamdiRH', fixes: [{ id: 'signin', label: 'Sign in again' }] } }
const WS = `#/workspace?p=${encodeURIComponent('C:\\code\\billing')}`

test('wrong account: the push card names the owner, switches the project account and pushes again', async ({ page }) => {
  const m = await open(page, WS, {}, [REFUSED])
  await expect(page.getByTestId('sync-push')).toBeVisible()
  await page.getByTestId('sync-push').click()
  const card = page.getByTestId('wrong-account')
  await expect(card).toContainText('GitHub refused access: wrong account')
  await expect(card).toContainText('acme-work/billing belongs to acme-work, but this folder uses Personal')
  await expect(card).toContainText('denied to hamdiRH')
  await expect(page.getByTestId('sync-problem')).toHaveCount(0)
  await page.getByTestId('wrong-switch').click()
  await expect(page.getByTestId('wrong-account')).toHaveCount(0)
  expect(m.sent.find((s) => s.action === 'assign')?.body).toEqual({ path: 'C:\\code\\billing', id: 'a2' })
  expect(m.pushes).toBe(2)
})

test('GitHub refused access for another reason (no other account owns the repository): the normal problem card stays', async ({ page }) => {
  await open(page, WS, { repos: [{ ...proj, github: 'stranger/tool' }] }, [REFUSED])
  await page.getByTestId('sync-push').click()
  await expect(page.getByTestId('sync-problem')).toContainText('GitHub refused access')
  await expect(page.getByTestId('wrong-account')).toHaveCount(0)
})

test('the repository belongs to the account in use: no wrong-account card', async ({ page }) => {
  await open(page, WS, { repos: [{ ...proj, account: 'a2' }] }, [REFUSED])
  await page.getByTestId('sync-push').click()
  await expect(page.getByTestId('sync-problem')).toBeVisible()
  await expect(page.getByTestId('wrong-account')).toHaveCount(0)
})
