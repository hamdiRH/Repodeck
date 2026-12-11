import { test, expect, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Patch 0051: the top bar of the workspace (reference: GitKraken top bar, review point 5). Part 1 mocked (port 4180), part 2 real Git (port 4181).
const TOKEN = 'e2e-token-0123456789'
const MOCK = 'http://127.0.0.1:4180'
const H = 'a'.repeat(40)
const proj = (name: string) => ({ path: `C:\\code\\${name}`, name, github: `bob/${name}`, ssh: false, account: '', warnings: [], missing: false })
const STATE = {
  message: '',
  profiles: [{ id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '' }],
  default: 'a1',
  repos: [proj('api'), proj('web')],
}
const ref = (name: string, current = false) => ({ full: `refs/heads/${name}`, name, kind: 'local', current, track: '', hash: H })

async function open(page: Page, o: { operation?: string; stashes?: unknown[]; changes?: unknown[] } = {}) {
  const sent: Record<string, any>[] = []
  await page.route('**/api/state', (r) => r.fulfill({ json: STATE }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  await page.route('**/api/git-view', (r) => r.fulfill({ json: { view: { branch: 'main', upstream: '', head: H, ahead: 0, behind: 0, operation: o.operation ?? '', width: 1, more: false,
    refs: [ref('main', true), ref('feature/one'), { full: 'refs/remotes/origin/main', name: 'origin/main', kind: 'remote', current: false, track: '', hash: H }],
    stashes: o.stashes ?? [], undo: null, changes: o.changes ?? [],
    commits: [{ hash: H, parents: [], author: 'bob', email: 'b@x.dev', date: new Date().toISOString(), refs: [], subject: 'First', col: 0, lines: [] }] } } }))
  await page.route('**/api/git-query', (r) => r.fulfill({ json: { pulls: [], note: '' } }))
  await page.route('**/api/git-branch', (r) => { sent.push(r.request().postDataJSON().git); return r.fulfill({ json: { message: 'Done.', conflicts: false } }) })
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/workspace?p=${encodeURIComponent('C:\\code\\api')}`)
  const hide = page.getByTestId('conflicts-hide')
  await expect(page.getByTestId('ws-top')).toBeVisible()
  if (await hide.isVisible().catch(() => false)) await hide.click()
  return sent
}

test('the bar shows the project, its folder, the account and the branch, and has icon buttons with labels', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('ws-name')).toHaveText('api')
  await expect(page.getByTestId('ws-path')).toHaveText('C:\\code\\api')
  await expect(page.getByTestId('ws-branch')).toHaveText('main')
  for (const id of ['undo-btn', 'sync-pull', 'sync-push', 'top-branch', 'top-stash', 'top-pop', 'console-btn', 'activity-btn', 'pr-btn', 'ws-refresh']) {
    await expect(page.getByTestId(id)).toBeVisible()
    await expect(page.getByTestId(id).locator('svg.ico')).toHaveCount(1)
  }
  await expect(page.locator('main h1, .main h1')).toHaveCount(1) // the page keeps its one heading for screen readers
})

test('the project picker lists the projects, narrows by typing and opens another one', async ({ page }) => {
  await open(page)
  await page.getByTestId('top-project').click()
  await expect(page.getByTestId('top-project-item')).toHaveCount(2)
  await page.getByTestId('top-project-filter').fill('we')
  await expect(page.getByTestId('top-project-item')).toHaveCount(1)
  await page.getByTestId('top-project-filter').fill('zzz')
  await expect(page.getByTestId('top-project-none')).toBeVisible()
  await page.getByTestId('top-project-filter').fill('web')
  await page.getByTestId('top-project-item').click()
  await expect(page.getByTestId('ws-name')).toHaveText('web')
  await expect(page.getByTestId('top-project-list')).toHaveCount(0)
})

test('the picker closes with Escape and with a click outside', async ({ page }) => {
  await open(page)
  await page.getByTestId('top-project').click()
  await expect(page.getByTestId('top-project-list')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('top-project-list')).toHaveCount(0)
  await page.getByTestId('top-branch-pick').click()
  await expect(page.getByTestId('top-branch-pick-list')).toBeVisible()
  await page.mouse.click(3, 300)
  await expect(page.getByTestId('top-branch-pick-list')).toHaveCount(0)
})

test('the branch picker lists local branches only and switching asks the engine to check out', async ({ page }) => {
  const sent = await open(page)
  await page.getByTestId('top-branch-pick').click()
  await expect(page.getByTestId('top-branch-item')).toHaveCount(2)
  await expect(page.getByTestId('top-branch-item').first()).toHaveAttribute('data-current', 'true')
  await expect(page.getByTestId('top-branch-item').first().getByRole('button')).toBeDisabled()
  await page.getByTestId('top-branch-item').nth(1).getByRole('button').click()
  await expect.poll(() => sent.length).toBe(1)
  expect(sent[0]).toMatchObject({ op: 'checkout', ref: 'refs/heads/feature/one', branch: 'main', operation: '' })
  await expect(page.getByTestId('notice-text')).toHaveText('Done.')
})

test('Branch opens the new-branch window, Stash and Pop ask the engine, and each is off when it cannot work', async ({ page }) => {
  const sent = await open(page, { stashes: [{ hash: 'b'.repeat(40), ref: 'stash@{0}', message: 'newest' }, { hash: 'c'.repeat(40), ref: 'stash@{1}', message: 'older' }], changes: [{ path: 'f', orig: '', code: 'M', staged: false, unstaged: true, x: '', y: 'M' }] })
  await page.getByTestId('top-branch').click()
  await expect(page.getByTestId('branch-dialog')).toHaveAttribute('data-kind', 'create')
  await page.getByTestId('branch-cancel').click()
  await page.getByTestId('top-stash').click()
  await expect.poll(() => sent.length).toBe(1)
  expect(sent[0]).toMatchObject({ op: 'stash' })
  await page.getByTestId('top-pop').click()
  await expect.poll(() => sent.length).toBe(2)
  expect(sent[1]).toMatchObject({ op: 'stash-pop', ref: 'b'.repeat(40) })
})

test('with nothing to stash or restore, Stash and Pop are off', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('top-stash')).toBeDisabled()
  await expect(page.getByTestId('top-pop')).toBeDisabled()
})

test('during a rebase, Branch, Stash and Pop are off and the branch picker cannot switch', async ({ page }) => {
  await open(page, { operation: 'rebase', stashes: [{ hash: 'b'.repeat(40), ref: 'stash@{0}', message: 'x' }] })
  await expect(page.getByTestId('ws-operation')).toBeVisible()
  for (const id of ['top-branch', 'top-stash', 'top-pop']) await expect(page.getByTestId(id)).toBeDisabled()
  await page.getByTestId('top-branch-pick').click()
  await expect(page.getByTestId('top-branch-item').nth(1).getByRole('button')).toBeDisabled()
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
  let dir = ''
  test.beforeAll(async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'rd-tb-')))
    dir = join(root, 'tbdemo')
    mkdirSync(dir)
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'config', 'user.name', 'Cora Committer')
    git(dir, 'config', 'user.email', 'cora@example.com')
    git(dir, 'remote', 'add', 'origin', 'https://github.com/example/tbdemo')
    writeFileSync(join(dir, 'f.txt'), 'one\n')
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'first')
    git(dir, 'branch', 'side')
    await call('scan', { folders: [root], depth: 2 })
  })
  test.afterAll(async () => { await call('remove-project', { path: dir }).catch(() => undefined) })

  test('switch branch from the bar, then stash and pop a change', async ({ page }) => {
    await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/workspace?p=${encodeURIComponent(dir)}`)
    await expect(page.getByTestId('ws-branch')).toHaveText('main')
    await page.getByTestId('top-branch-pick').click()
    await page.getByTestId('top-branch-item').filter({ hasText: 'side' }).getByRole('button').click()
    await expect(page.getByTestId('ws-branch')).toHaveText('side')
    expect(git(dir, 'branch', '--show-current')).toBe('side')
    // stash
    writeFileSync(join(dir, 'f.txt'), 'one\ntwo\n')
    await expect(page.getByTestId('top-stash')).toBeEnabled()
    await page.getByTestId('top-stash').click()
    await expect(page.getByTestId('top-pop')).toBeEnabled()
    expect(readFileSync(join(dir, 'f.txt'), 'utf8')).toBe('one\n')
    expect(git(dir, 'stash', 'list')).toContain('stash@{0}')
    // pop
    await page.getByTestId('top-pop').click()
    await expect(page.getByTestId('top-pop')).toBeDisabled()
    expect(readFileSync(join(dir, 'f.txt'), 'utf8')).toBe('one\ntwo\n')
    expect(git(dir, 'stash', 'list')).toBe('')
  })
})
