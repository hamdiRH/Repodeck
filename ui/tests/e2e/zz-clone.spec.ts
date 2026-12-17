import { test, expect, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// File name starts with "zz" on purpose: part 2 scans a folder on the shared engine (port 4181), which changes its folder list,
// and scan.spec.ts expects the starting list. Running last keeps the tests from disturbing each other.
const TOKEN = 'e2e-token-0123456789'

// ---------- Part 1: the Clone window, with answers given by the test ----------
const MOCK = 'http://127.0.0.1:4180'
const P = (name: string, extra: Record<string, unknown> = {}) => ({ path: `C:\\code\\${name}`, name, github: `bob/${name}`, ssh: false, account: '', warnings: [], missing: false, ...extra })
const STATE = {
  message: '',
  profiles: [{ id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '' }, { id: 'a2', label: 'Work', username: 'bob-w', name: 'Bob', email: 'b@w.dev', sshKey: '', color: '' }],
  default: 'a1',
  rules: [{ id: 'r1', type: 'owner', value: 'acme', account: 'a2' }],
  repos: [P('plain'), P('mine', { github: 'bob-w/mine' }), P('chosen', { github: 'bob-w/chosen', account: 'a2' })],
  cloneDir: 'C:\\code',
}

async function openClone(page: Page, repoList?: (r: import('@playwright/test').Route) => Promise<void>) {
  await page.route('**/api/repo-list', repoList ?? ((r) => r.fulfill({ json: { repos: [] } })))
  await page.route('**/api/state', (r) => r.fulfill({ json: STATE }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/projects`)
  await page.getByTestId('open-clone').click()
  await expect(page.getByTestId('clone-dialog')).toBeVisible()
}

test('the window starts with the saved folder and the default account, and Clone needs a valid repository', async ({ page }) => {
  await openClone(page)
  await expect(page.getByTestId('clone-dest')).toHaveValue('C:\\code')
  await expect(page.getByTestId('clone-account')).toHaveValue('a1')
  await expect(page.getByTestId('clone-start')).toBeDisabled()
  await page.getByTestId('clone-url').fill('not a repo')
  await expect(page.getByTestId('clone-url-hint')).toContainText('not a GitHub repository')
  await expect(page.getByTestId('clone-start')).toBeDisabled()
  await page.getByTestId('clone-url').fill('https://github.com/bob/app.git')
  await expect(page.getByTestId('clone-start')).toBeEnabled()
  await page.getByTestId('clone-dest').fill('code')
  await expect(page.getByTestId('clone-dest-hint')).toContainText('full path')
  await expect(page.getByTestId('clone-start')).toBeDisabled()
})

test('the account follows the owner: rule first, same username next, default otherwise; a manual choice stays', async ({ page }) => {
  await openClone(page)
  const url = page.getByTestId('clone-url')
  const acct = page.getByTestId('clone-account')
  await url.fill('Acme/tool')
  await expect(acct).toHaveValue('a2')
  await expect(page.getByTestId('clone-account-why')).toContainText('your rule sends Acme')
  await url.fill('bob-w/tool')
  await expect(acct).toHaveValue('a2')
  await expect(page.getByTestId('clone-account-why')).toContainText('this account is bob-w')
  await url.fill('stranger/tool')
  await expect(acct).toHaveValue('a1')
  await expect(page.getByTestId('clone-account-why')).toContainText('default account')
  await acct.selectOption('a2')
  await url.fill('bob/other')
  await expect(acct).toHaveValue('a2') // the user chose, so it is not changed again
  await expect(page.getByTestId('clone-account-why')).not.toContainText('Suggested')
})

test('the list of the account loads when the window opens, with cards, a filter, a pick and a failure on Refresh', async ({ page }) => {
  let asked: unknown = null
  const iso = (ms: number) => new Date(Date.now() - ms).toISOString()
  await openClone(page, async (r) => {
    asked = r.request().postDataJSON()
    await r.fulfill({ json: { repos: [{ name: 'bob/alpha', private: true, description: 'First', updated: iso(3 * 3600e3) }, { name: 'bob/beta', private: false, description: '', updated: iso(30 * 3600e3) }, { name: 'acme/gamma', private: false, description: 'Third tool' }, { name: 'bob/plain', private: false, description: '', updated: iso(86400e3) }] } })
  })
  await expect(page.getByTestId('clone-repo')).toHaveCount(4)
  expect(asked).toMatchObject({ id: 'a1' })
  const first = page.getByTestId('clone-repo').first()
  await expect(first).toContainText('bob/alpha')
  await expect(first).toContainText('Private')
  await expect(first).toContainText('Updated 3 hours ago')
  await expect(first).toHaveAttribute('data-pill', 'private')
  await expect(page.getByTestId('clone-repo').nth(1)).toContainText('Public')
  await expect(page.getByTestId('clone-repo').nth(1)).toContainText('Updated 1 day ago')
  await expect(page.getByTestId('clone-repo').nth(3)).toHaveAttribute('data-pill', 'disk') // bob/plain is already a project
  await expect(page.getByTestId('clone-repo').nth(3)).toContainText('On disk')
  await expect(page.getByTestId('clone-repo').nth(3)).toContainText('Cloned already')
  await page.getByTestId('clone-filter').fill('third')
  await expect(page.getByTestId('clone-repo')).toHaveCount(1)
  await page.getByTestId('clone-repo').click()
  await expect(page.getByTestId('clone-url')).toHaveValue('acme/gamma')
  await expect(page.getByTestId('clone-repo')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('clone-account')).toHaveValue('a2') // chosen by the rule for acme
  await page.getByTestId('clone-filter').fill('zzz')
  await expect(page.getByTestId('clone-list-empty')).toBeVisible()

  await page.unroute('**/api/repo-list')
  await page.route('**/api/repo-list', (r) => r.fulfill({ status: 400, json: { error: 'the saved login has expired, sign out and sign in again' } }))
  await page.getByTestId('clone-load').click()
  await expect(page.getByTestId('clone-list-error')).toContainText('expired')
})

test('choosing another account loads the list of that account', async ({ page }) => {
  const ids: string[] = []
  await openClone(page, async (r) => { ids.push((r.request().postDataJSON() as { id: string }).id); await r.fulfill({ json: { repos: [] } }) })
  await expect.poll(() => ids).toEqual(['a1'])
  await page.getByTestId('clone-account').selectOption('a2')
  await expect.poll(() => ids).toEqual(['a1', 'a2'])
})

test('cloning sends the choices, shows the engine message, and a failure keeps the window open', async ({ page }) => {
  await openClone(page)
  const bodies: Record<string, unknown>[] = []
  let fail = true
  await page.route('**/api/clone', async (r) => {
    bodies.push(r.request().postDataJSON())
    if (fail) await r.fulfill({ status: 400, json: { error: 'clone failed:\nrepository not found' } })
    else await r.fulfill({ json: { ...STATE, message: 'Cloned to C:\\code\\app using Work' } })
  })
  await page.getByTestId('clone-url').fill('acme/app')
  await page.getByTestId('clone-protocol').selectOption('ssh')
  await page.getByTestId('clone-start').click()
  await expect(page.getByTestId('clone-error')).toContainText('repository not found')
  expect(bodies[0]).toMatchObject({ id: 'a2', url: 'acme/app', dest: 'C:\\code', protocol: 'ssh' })
  await expect(page.getByTestId('clone-start')).toBeEnabled() // can try again
  fail = false
  await page.getByTestId('clone-start').click()
  await expect(page.getByTestId('clone-done')).toContainText('Cloned to C:\\code\\app using Work')
  await expect(page.getByTestId('clone-start')).toBeDisabled()
  await page.getByTestId('clone-close').click()
  await expect(page.getByTestId('clone-dialog')).toHaveCount(0)
})

test('project rows offer an account choice, and a "wrong account" fix for the owner\'s account', async ({ page }) => {
  await page.route('**/api/state', (r) => r.fulfill({ json: STATE }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  const calls: Record<string, unknown>[] = []
  await page.route('**/api/assign', async (r) => { calls.push(r.request().postDataJSON()); await r.fulfill({ json: { ...STATE, message: 'ok' } }) })
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/projects`)
  const row = (n: string) => page.getByTestId('project-row').filter({ has: page.getByTestId('project-name').getByText(n, { exact: true }) })
  const pick = (n: string) => row(n).getByTestId('project-select').click()
  await pick('plain')
  await expect(page.getByTestId('project-better')).toHaveCount(0) // owner bob uses the account of bob
  await pick('chosen')
  await expect(page.getByTestId('project-better')).toHaveCount(0) // already on the owner's account
  await pick('mine')
  await expect(page.getByTestId('project-better')).toContainText('belongs to bob-w, but it uses Personal')
  await page.getByTestId('project-use-better').click()
  await expect.poll(() => calls.length).toBe(1)
  expect(calls[0]).toMatchObject({ path: 'C:\\code\\mine', id: 'a2' })
  await pick('chosen')
  await page.getByTestId('project-account-select').selectOption('')
  await expect.poll(() => calls.length).toBe(2)
  expect(calls[1]).toMatchObject({ path: 'C:\\code\\chosen', id: '' })
  await pick('plain')
  await expect(page.getByTestId('project-account-select').locator('option').first()).toHaveText('Default account (Personal)')
})

// ---------- Part 2: the real engine (port 4181): a real project, real account choice, real Git settings ----------
const ENGINE = 'http://127.0.0.1:4181'
const call = async (action: string, body: Record<string, unknown> = {}) => {
  const res = await fetch(`${ENGINE}/api/${action}`, { method: 'POST', headers: { 'X-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const json = (await res.json()) as Record<string, any>
  if (!res.ok) throw new Error(`${action}: ${json.error}`)
  return json
}
const gitOut = (cwd: string, ...args: string[]) => spawnSync('git', args, { cwd, encoding: 'utf8' }).stdout.trim()

test.describe('real engine', () => {
  test.describe.configure({ mode: 'serial' })
  let root = ''
  let dir = ''
  const ids: string[] = []

  test.beforeAll(async () => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'rd-acct-')))
    dir = join(root, 'demo')
    mkdirSync(dir)
    spawnSync('git', ['init', '-q'], { cwd: dir })
    spawnSync('git', ['remote', 'add', 'origin', 'https://github.com/ownerw-e2e/demo'], { cwd: dir })
    for (const [username, email] of [['personal-e2e', 'me@personal.test'], ['ownerw-e2e', 'me@work.test']] as const) {
      await call('save', { profile: { id: '', label: username, username, name: 'Me', email, sshKey: '' } })
    }
    const s = await call('state')
    for (const p of s.profiles as { id: string; username: string }[]) if (p.username.endsWith('-e2e')) ids.push(p.id)
    await call('default', { id: ids[0] })
    await call('scan', { folders: [root], depth: 2 })
  })
  test.afterAll(async () => {
    await call('remove-project', { path: dir }).catch(() => undefined)
    for (const id of ids) await call('delete', { id }).catch(() => undefined)
  })

  test('the row offers the owner\'s account; using it really sets the Git identity; "default" undoes it', async ({ page }) => {
    await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/projects`)
    const row = page.getByTestId('project-row').filter({ has: page.getByTestId('project-name').getByText('demo', { exact: true }) })
    await expect(row).toBeVisible()
    await row.getByTestId('project-select').click()
    const panel = page.getByTestId('project-panel')
    await expect(panel.getByTestId('project-better')).toContainText('belongs to ownerw-e2e')
    await panel.getByTestId('project-use-better').click()
    await expect(panel.getByTestId('project-better')).toHaveCount(0)
    await expect(panel.getByTestId('project-account')).toHaveText('ownerw-e2e')
    expect(gitOut(dir, 'config', 'user.email')).toBe('me@work.test')
    await panel.getByTestId('project-account-select').selectOption(ids[0]!)
    await expect(panel.getByTestId('project-account')).toHaveText('personal-e2e')
    expect(gitOut(dir, 'config', 'user.email')).toBe('me@personal.test')
    await panel.getByTestId('project-account-select').selectOption('')
    await expect(panel.getByTestId('project-account')).toContainText('(default)')
  })

  test('cloning into a folder that does not exist is refused by the engine and the message is shown', async ({ page }) => {
    await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/projects`)
    await page.getByTestId('open-clone').click()
    await page.getByTestId('clone-url').fill('example/demo')
    await page.getByTestId('clone-dest').fill(join(root, 'no-such-folder'))
    await page.getByTestId('clone-start').click()
    await expect(page.getByTestId('clone-error')).toContainText('destination folder not found')
  })
})
