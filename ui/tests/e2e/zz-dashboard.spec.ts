import { test, expect, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Patch 0053: the Dashboard (board: Dashboard). Part 1 mocked (port 4180), part 2 real Git (port 4181).
const TOKEN = 'e2e-token-0123456789'
const MOCK = 'http://127.0.0.1:4180'
const proj = (name: string, o: Record<string, unknown> = {}) => ({ path: `C:\\code\\${name}`, name, github: `bob/${name}`, ssh: false, account: '', warnings: [], missing: false, ...o })
const STATE = {
  message: '',
  profiles: [{ id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '#2D6BE0' }],
  default: 'a1',
  favorites: ['C:\\code\\zulu'],
  repos: [proj('zulu'), proj('alpha'), proj('dirty'), proj('behind'), proj('gone', { missing: true })],
}
const g = (o: Record<string, unknown> = {}) => ({ branch: 'main', changed: 0, ahead: 0, behind: 0, upstream: true, error: false, ...o })
const GIT = { git: { 'C:\\code\\zulu': g(), 'C:\\code\\alpha': g({ ahead: 1 }), 'C:\\code\\dirty': g({ changed: 3 }), 'C:\\code\\behind': g({ behind: 2 }) } }
const NOW = Math.floor(Date.now() / 1000)
const INFO = {
  tools: [
    { id: 'git', version: '2.47.0', ok: true, note: '' },
    { id: 'gh', version: '', ok: false, note: 'not installed' },
    { id: 'ssh-agent', version: '', ok: false, note: 'not running' },
    { id: 'credential-helper', version: '', ok: true, note: 'manager' },
  ],
  recent: [
    { path: 'C:\\code\\dirty', name: 'dirty', hash: 'a'.repeat(40), author: 'Ann Author', email: 'ann@example.com', subject: 'fix the thing', at: NOW - 180 },
    { path: 'C:\\code\\zulu', name: 'zulu', hash: 'b'.repeat(40), author: 'Bob', email: '1+bob@users.noreply.github.com', subject: 'feat: dashboard', at: NOW - 7300 },
  ],
}

async function open(page: Page, o: { state?: unknown; info?: unknown | null; sync?: (b: unknown) => unknown } = {}) {
  const sent: Record<string, any>[] = []
  await page.route('**/api/state', (r) => r.fulfill({ json: o.state ?? STATE }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: GIT }))
  await page.route('**/api/status', (r) => r.fulfill({ json: { gcmAvailable: true, gcm: ['bob'], ghInstalled: false, gh: {} } }))
  await page.route('**/api/verify', (r) => r.fulfill({ json: {} }))
  await page.route('**/api/dashboard-info', (r) => (o.info === null ? r.fulfill({ status: 400, json: { error: 'unknown action' } }) : r.fulfill({ json: o.info ?? INFO })))
  await page.route('**/api/all-sync', (r) => { sent.push(r.request().postDataJSON()); return r.fulfill({ json: { rows: [{ name: 'dirty', path: 'C:\\code\\dirty', text: 'could not reach GitHub', bad: true }, { name: 'behind', path: 'C:\\code\\behind', text: '2 to pull', bad: false }, { name: 'zulu', path: 'C:\\code\\zulu', text: 'up to date', bad: false }] } }) })
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/dashboard`)
  await expect(page.getByTestId('dash')).toBeVisible()
  return sent
}

test('the page has its heading, a welcome with the default account and the four numbers', async ({ page }) => {
  await open(page)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard')
  await expect(page.getByTestId('dash-title')).toHaveText('Welcome back, bob')
  await expect(page.getByTestId('stat-accounts-n')).toHaveText('1')
  await expect(page.getByTestId('stat-accounts-d')).toHaveText('All connected')
  await expect(page.getByTestId('stat-projects-n')).toHaveText('5')
  await expect(page.getByTestId('stat-projects-d')).toHaveText('1 folder not found')
  await expect(page.getByTestId('stat-sync-n')).toHaveText('2')
  await expect(page.getByTestId('stat-sync-d')).toHaveText('1 to pull, 1 to push')
  await expect(page.getByTestId('stat-attention-n')).toHaveText('3') // dirty, behind, gone
  await expect(page.getByTestId('stat-attention')).toHaveClass(/attn/)
})

test('Your projects: favourites first, then those that need you, with their status', async ({ page }) => {
  await open(page)
  const rows = page.getByTestId('dash-project')
  await expect(rows).toHaveCount(4)
  await expect(rows.nth(0)).toContainText('zulu')
  await expect(rows.nth(0).getByTestId('dash-project-status')).toHaveAttribute('data-kind', 'clean')
  await expect(rows.nth(1).getByTestId('dash-project-status')).toHaveText('2 to pull') // then those that need you, by name: behind, dirty, gone
  await expect(rows.nth(2).getByTestId('dash-project-status')).toHaveAttribute('data-kind', 'changed')
  await expect(rows.nth(2).getByTestId('dash-project-status')).toHaveText('3 changed')
  await expect(rows.nth(3).getByTestId('dash-project-status')).toHaveAttribute('data-kind', 'missing')
  await rows.nth(2).getByTestId('dash-project-open').click()
  await expect(page).toHaveURL(/#\/workspace\?p=C%3A%5Ccode%5Cdirty/)
})

test('Recent activity lists the newest commits with who, where, what and how long ago', async ({ page }) => {
  await open(page)
  const rows = page.getByTestId('dash-activity-row')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('Ann Author committed to dirty')
  await expect(rows.nth(0)).toContainText('fix the thing')
  await expect(rows.nth(0).getByTestId('dash-activity-when')).toHaveText('3 minutes ago')
  await expect(rows.nth(1).getByTestId('dash-activity-when')).toHaveText('2 hours ago')
})

test('System health: five rows, each with a state, and a count of warnings', async ({ page }) => {
  await open(page)
  const rows = page.getByTestId('dash-health-row')
  await expect(rows).toHaveCount(5)
  await expect(rows.nth(0)).toContainText('2.47.0')
  await expect(rows.nth(0).getByTestId('dash-health-pill')).toHaveText('Healthy')
  await expect(rows.nth(1).getByTestId('dash-health-pill')).toHaveText('Not installed')
  await expect(rows.nth(2)).toContainText('1 account signed in')
  await expect(rows.nth(3).getByTestId('dash-health-pill')).toHaveText('Start it')
  await expect(page.getByTestId('dash-health-count')).toHaveText('2 warnings')
})

test('an engine without the dashboard action still shows the page, with the health rows unavailable', async ({ page }) => {
  await open(page, { info: null })
  await expect(page.getByTestId('stat-projects-n')).toHaveText('5')
  await expect(page.getByTestId('dash-activity-none')).toBeVisible()
  await expect(page.getByTestId('dash-health-row').first().getByTestId('dash-health-pill')).toHaveText('Unavailable')
})

test('with no projects and no accounts the cards explain what to do', async ({ page }) => {
  await open(page, { state: { message: '', profiles: [], default: '', repos: [] } })
  await expect(page.getByTestId('dash-title')).toHaveText('Welcome to Repodeck')
  await expect(page.getByTestId('stat-accounts-d')).toHaveText('Add your first account')
  await expect(page.getByTestId('dash-projects-none')).toBeVisible()
  await expect(page.getByTestId('quick-fetch')).toBeDisabled()
  await expect(page.getByTestId('stat-attention-d')).toHaveText('All good')
})

test('quick actions: Clone and Scan open the Projects windows, Add account opens its window', async ({ page }) => {
  await open(page)
  await page.getByTestId('quick-clone').click()
  await expect(page.getByTestId('clone-dialog')).toBeVisible()
  await expect(page).toHaveURL(/#\/projects$/) // the request word is cleared, so Back does not reopen it
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/dashboard`)
  await page.getByTestId('quick-scan').click()
  await expect(page.getByTestId('scan-dialog')).toBeVisible()
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/dashboard`)
  await page.getByTestId('quick-account').click()
  await expect(page.getByTestId('add-dialog')).toBeVisible()
})

test('Fetch all asks the engine to fetch only, then says how many have news and which had a problem', async ({ page }) => {
  const sent = await open(page)
  await page.getByTestId('quick-fetch').click()
  await expect(page.getByTestId('dash-fetched')).toContainText('Fetched 3 projects. 1 have new commits to pull.')
  await expect(page.getByTestId('dash-fetch-bad')).toContainText('dirty')
  await expect(page.getByTestId('dash-fetch-bad')).toContainText('could not reach GitHub')
  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({ app: 'fetch' })
  expect(sent[0]!.paths).toBeUndefined() // all projects
  await page.getByTestId('dash-fetched-close').click()
  await expect(page.getByTestId('dash-fetched')).toHaveCount(0)
})

// ---------- Part 2: real Git ----------
const ENGINE = 'http://127.0.0.1:4181'
const call = async (action: string, body: Record<string, unknown> = {}) => {
  const res = await fetch(`${ENGINE}/api/${action}`, { method: 'POST', headers: { 'X-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const json = (await res.json()) as Record<string, any>
  if (!res.ok) throw new Error(`${action}: ${json.error}`)
  return json
}
const git = (cwd: string, ...args: string[]) => {
  const r = spawnSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout.trim()
}

test.describe('real engine', () => {
  test.describe.configure({ mode: 'serial' })
  let root = ''
  test.beforeAll(async () => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'rd-dash-')))
    for (const name of ['dashone', 'dashtwo']) {
      const dir = join(root, name)
      mkdirSync(dir)
      git(dir, 'init', '-q', '-b', 'main')
      git(dir, 'config', 'user.name', 'Cora Committer')
      git(dir, 'config', 'user.email', 'cora@example.com')
      git(dir, 'remote', 'add', 'origin', `https://github.com/example/${name}`)
      writeFileSync(join(dir, 'f.txt'), 'one\n')
      git(dir, 'add', '.')
      git(dir, 'commit', '-q', '-m', `first commit of ${name}`)
    }
    writeFileSync(join(root, 'dashtwo', 'f.txt'), 'one\ntwo\n') // a change that is not committed
    await call('scan', { folders: [root], depth: 2 })
  })
  test.afterAll(async () => {
    for (const name of ['dashone', 'dashtwo']) await call('remove-project', { path: join(root, name) }).catch(() => undefined)
  })

  test('real projects: the recent commit, the changed project and the real Git version', async ({ page }) => {
    await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/dashboard`)
    await expect(page.getByTestId('dash-activity-row').filter({ hasText: 'first commit of dashone' })).toBeVisible()
    await expect(page.getByTestId('dash-activity-row').filter({ hasText: 'Cora Committer committed to dashtwo' })).toBeVisible()
    const dirty = page.getByTestId('dash-project').filter({ hasText: 'dashtwo' })
    await expect(dirty.getByTestId('dash-project-status')).toHaveText('1 changed')
    await expect(page.getByTestId('stat-attention-n')).not.toHaveText('0')
    const gitRow = page.getByTestId('dash-health-row').first()
    await expect(gitRow.getByTestId('dash-health-pill')).toHaveText('Healthy')
    await expect(gitRow.getByTestId('dash-health-value')).toHaveText(/^\d+\.\d+/)
  })
})
