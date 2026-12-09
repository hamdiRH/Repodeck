import { test, expect, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// "zz": part 2 scans a folder on the shared engine (port 4181), which changes its folder list; this runs after scan.spec.ts.
const TOKEN = 'e2e-token-0123456789'

// ---------- Part 1: the commit form, with answers given by the test ----------
const MOCK = 'http://127.0.0.1:4180'
const STATE = {
  message: '',
  profiles: [{ id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '' }],
  default: 'a1',
  repos: [{ path: 'C:\\code\\api', name: 'api', github: 'bob/api', ssh: false, account: '', warnings: [], missing: false }],
}
const baseView = (over: Record<string, unknown> = {}) => ({
  view: {
    branch: 'main', upstream: 'origin/main', head: 'a'.repeat(40), ahead: 0, behind: 0, operation: '', width: 1, more: false, refs: [], stashes: [],
    changes: [{ path: 'src/server.go', code: 'M' }, { path: 'ui/drawer.tsx', code: 'M' }, { path: 'notes.txt', code: '?' }],
    commits: [{ hash: 'a'.repeat(40), parents: [], author: 'bob', email: 'b@x.dev', date: new Date().toISOString(), refs: ['HEAD -> refs/heads/main'], subject: 'First', col: 0, lines: [] }],
    ...over,
  },
})
async function open(page: Page, view = baseView()) {
  await page.route('**/api/state', (r) => r.fulfill({ json: STATE }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  await page.route('**/api/git-view', (r) => r.fulfill({ json: view }))
  const sent: Record<string, any>[] = []
  await page.route('**/api/git-commit', async (r) => { const b = r.request().postDataJSON(); sent.push(b); await r.fulfill({ json: b.git.confirmed ? { message: 'Committed', committed: true } : nextAnswer.value }) })
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/workspace?p=${encodeURIComponent('C:\\code\\api')}`)
  // while a merge or rebase waits, the Conflicts screen is shown first; these tests look at the panels
  const hide = page.getByTestId('conflicts-hide')
  await expect(page.getByTestId('commit-box').or(hide)).toBeVisible()
  if (await hide.isVisible()) await hide.click()
  await expect(page.getByTestId('commit-box')).toBeVisible()
  return sent
}
const nextAnswer: { value: Record<string, unknown> } = { value: { message: 'Committed', committed: true } }

test('tracked files start ticked, the new file unticked; Commit waits for a title and a ticked file', async ({ page }) => {
  nextAnswer.value = { message: 'Committed', committed: true }
  await open(page)
  const ticks = page.getByTestId('ws-tick')
  await expect(ticks).toHaveCount(3)
  await expect(ticks.nth(0)).toBeChecked()
  await expect(ticks.nth(1)).toBeChecked()
  await expect(ticks.nth(2)).not.toBeChecked()
  await expect(page.getByTestId('commit-go')).toBeDisabled()
  await expect(page.getByTestId('commit-blocker')).toContainText('Write a commit title')
  await page.getByTestId('commit-title').fill('feat: x')
  await expect(page.getByTestId('commit-go')).toBeEnabled()
  await page.getByTestId('stage-all').click() // everything ticked -> button turns into Unstage all
  await expect(ticks.nth(2)).toBeChecked()
  await page.getByTestId('stage-all').click()
  await expect(ticks.nth(0)).not.toBeChecked()
  await expect(page.getByTestId('commit-go')).toBeDisabled()
  await expect(page.getByTestId('commit-blocker')).toContainText('Tick at least one file')
})

test('Commit sends only the ticked files, the title, the description and what the user was looking at', async ({ page }) => {
  const sent = await open(page)
  await page.getByTestId('ws-tick').nth(1).uncheck()
  await page.getByTestId('commit-title').fill('fix: port')
  await page.getByTestId('commit-body').fill('Longer text')
  await page.getByTestId('commit-go').click()
  await expect(page.getByTestId('commit-done')).toHaveText('Committed')
  expect(sent[0]).toMatchObject({ path: 'C:\\code\\api', git: { files: ['src/server.go'], title: 'fix: port', body: 'Longer text', push: false, op: '', branch: 'main', operation: '', confirmed: false } })
  await expect(page.getByTestId('commit-title')).toHaveValue('') // the form is cleared after a commit
})

test('Commit & Push asks for the push; a rejected push still says the commit was made', async ({ page }) => {
  const sent = await open(page)
  nextAnswer.value = { committed: true, message: 'Committed, but not pushed', problem: { title: 'The remote has newer work', help: 'Pull first, then push.', details: 'rejected', fixes: [{ id: 'pull', label: 'Pull first' }] } }
  await page.getByTestId('commit-title').fill('feat: y')
  await page.getByTestId('commit-push').click()
  await expect(page.getByTestId('commit-partial')).toContainText('Committed, but not pushed')
  await expect(page.getByTestId('commit-partial')).toContainText('The remote has newer work')
  expect(sent[0]!.git.push).toBe(true)
})

test('a secret warning stops the commit; going back sends nothing more; "Commit anyway" confirms', async ({ page }) => {
  const sent = await open(page)
  nextAnswer.value = { risks: [{ path: '.env', why: 'usually holds passwords or keys' }, { path: 'big.bin', why: 'very large file' }] }
  await page.getByTestId('commit-title').fill('feat: z')
  await page.getByTestId('commit-go').click()
  await expect(page.getByTestId('risk-dialog')).toBeVisible()
  await expect(page.getByTestId('risk-item')).toHaveCount(2)
  await expect(page.getByTestId('risk-list')).toContainText('usually holds passwords or keys')
  await expect(page.getByTestId('risk-cancel')).toBeFocused() // Enter never confirms by accident
  await page.getByTestId('risk-cancel').click()
  await expect(page.getByTestId('risk-dialog')).toHaveCount(0)
  expect(sent).toHaveLength(1)
  expect(sent[0]!.git.confirmed).toBe(false)
  nextAnswer.value = { risks: [{ path: '.env', why: 'usually holds passwords or keys' }] }
  await expect(page.getByTestId('commit-title')).toHaveValue('feat: z') // nothing lost
  await page.getByTestId('commit-go').click()
  await page.getByTestId('risk-ok').click()
  await expect(page.getByTestId('commit-done')).toBeVisible()
  expect(sent[2]!.git.confirmed).toBe(true)
})

test('an engine refusal is shown and keeps what was typed', async ({ page }) => {
  await open(page)
  await page.route('**/api/git-commit', (r) => r.fulfill({ status: 400, json: { error: 'the repository changed in the meantime, refresh and try again' } }))
  await page.getByTestId('commit-title').fill('feat: q')
  await page.getByTestId('commit-go').click()
  await expect(page.getByTestId('commit-error')).toContainText('changed in the meantime')
  await expect(page.getByTestId('commit-title')).toHaveValue('feat: q')
  nextAnswer.value = { problem: { title: 'Cannot commit', help: 'Fix it', details: 'x', fixes: [] } }
  await page.unroute('**/api/git-commit')
  await page.route('**/api/git-commit', (r) => r.fulfill({ json: nextAnswer.value }))
  await page.getByTestId('commit-go').click()
  await expect(page.getByTestId('commit-problem')).toContainText('Cannot commit')
})

test('amend: refused when the last commit is already on the remote; allowed otherwise and sends op amend', async ({ page }) => {
  const pushed = baseView({ commits: [{ hash: 'a'.repeat(40), parents: [], author: 'bob', email: '', date: new Date().toISOString(), refs: ['HEAD -> refs/heads/main', 'refs/remotes/origin/main'], subject: 'First', col: 0, lines: [] }] })
  await open(page, pushed)
  await expect(page.getByTestId('commit-amend')).toBeDisabled()
  await expect(page.getByTestId('commit-amend-why')).toContainText('force push')
  const p2 = await page.context().newPage()
  const sent = await open(p2)
  await expect(p2.getByTestId('commit-amend')).toBeEnabled()
  await p2.getByTestId('commit-amend').check()
  await expect(p2.getByTestId('commit-go')).toHaveText('Amend commit')
  await p2.getByTestId('commit-title').fill('reworded')
  await p2.getByTestId('commit-go').click()
  await expect.poll(() => sent.length).toBe(1)
  expect(sent[0]!.git.op).toBe('amend')
})

test('conflicts and other operations block Commit; a merge commit takes every file and locks the ticks', async ({ page }) => {
  await open(page, baseView({ changes: [{ path: 'a.go', code: 'U' }, { path: 'b.go', code: 'M' }] }))
  await page.getByTestId('commit-title').fill('x')
  await expect(page.getByTestId('commit-go')).toBeDisabled()
  await expect(page.getByTestId('commit-blocker')).toContainText('Resolve the conflicts')
  const p2 = await page.context().newPage()
  await open(p2, baseView({ operation: 'rebase' }))
  await p2.getByTestId('commit-title').fill('x')
  await expect(p2.getByTestId('commit-blocker')).toContainText('Finish or abort')
  const p3 = await page.context().newPage()
  const sent = await open(p3, baseView({ operation: 'merge', changes: [{ path: 'a.go', code: 'M' }, { path: 'n.txt', code: 'A' }] }))
  await expect(p3.getByTestId('ws-tick').first()).toBeDisabled()
  await expect(p3.getByTestId('ws-tick').first()).toBeChecked()
  await expect(p3.getByTestId('commit-merge-note')).toBeVisible()
  await p3.getByTestId('commit-title').fill("Merge branch 'c1'")
  await p3.getByTestId('commit-go').click()
  await expect.poll(() => sent.length).toBe(1)
  expect(sent[0]!.git.files).toEqual(['a.go', 'n.txt'])
  expect(sent[0]!.git.operation).toBe('merge')
})

// ---------- Part 2: real commits in real repositories on the real engine (port 4181) ----------
const ENGINE = 'http://127.0.0.1:4181'
const call = async (action: string, body: Record<string, unknown> = {}) => {
  const res = await fetch(`${ENGINE}/api/${action}`, { method: 'POST', headers: { 'X-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const json = (await res.json()) as Record<string, any>
  if (!res.ok) throw new Error(`${action}: ${json.error}`)
  return json
}
const git = (cwd: string, ...args: string[]) => {
  const r = spawnSync('git', ['-c', 'user.name=Tester', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout.trim()
}

test.describe('real engine', () => {
  test.describe.configure({ mode: 'serial' })
  let dir = ''
  let bare = ''
  test.beforeAll(async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'rd-commit-')))
    bare = join(root, 'remote.git')
    dir = join(root, 'cdemo')
    mkdirSync(bare)
    git(bare, 'init', '-q', '--bare', '-b', 'main')
    mkdirSync(dir)
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'remote', 'add', 'origin', 'https://github.com/example/cdemo')
    git(dir, 'config', 'user.name', 'Tester')
    git(dir, 'config', 'user.email', 't@example.com') // the test engine has no identity of its own
    git(dir, 'config', `url.${bare}.insteadOf`, 'https://github.com/example/cdemo') // pushes go to the local bare copy
    writeFileSync(join(dir, 'a.txt'), 'one\n')
    writeFileSync(join(dir, 'b.txt'), 'bee\n')
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'First commit')
    git(dir, 'push', '-q', '-u', 'origin', 'main')
    await call('scan', { folders: [root], depth: 2 })
  })
  test.afterAll(async () => { await call('remove-project', { path: dir }).catch(() => undefined) })

  const go = async (page: Page) => {
    await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/workspace?p=${encodeURIComponent(dir)}`)
    await expect(page.getByTestId('ws-name')).toHaveText('cdemo')
  }

  test('only ticked files are committed; unticked changes and new files stay in the folder', async ({ page }) => {
    writeFileSync(join(dir, 'a.txt'), 'one changed\n')
    writeFileSync(join(dir, 'b.txt'), 'bee changed\n')
    writeFileSync(join(dir, 'new.txt'), 'brand new\n')
    await go(page)
    await expect(page.getByTestId('ws-change')).toHaveCount(3)
    const row = (name: string) => page.getByTestId('ws-change').filter({ hasText: name })
    await row('b.txt').getByTestId('ws-tick').uncheck()
    await page.getByTestId('commit-title').fill('Change a only')
    await page.getByTestId('commit-body').fill('Body text')
    await page.getByTestId('commit-go').click()
    await expect(page.getByTestId('commit-done')).toBeVisible()
    expect(git(dir, 'log', '-1', '--format=%s')).toBe('Change a only')
    expect(git(dir, 'show', '--name-only', '--format=', 'HEAD')).toBe('a.txt')
    expect(git(dir, 'log', '-1', '--format=%b')).toBe('Body text')
    expect(git(dir, 'status', '--porcelain').split('\n').map((l) => l.trim()).sort()).toEqual(['?? new.txt', 'M b.txt'])
    // the screen read again by itself
    await expect(page.getByTestId('ws-change')).toHaveCount(2)
    await expect(page.getByTestId('ws-commit').first()).toContainText('Change a only')
    await expect(page.getByTestId('ws-ahead')).toHaveText('1 ahead')
  })

  test('a secret file asks first; going back commits nothing; Commit anyway commits it', async ({ page }) => {
    writeFileSync(join(dir, '.env'), 'API_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123456789\n')
    await go(page)
    const before = git(dir, 'rev-parse', 'HEAD')
    const env = page.getByTestId('ws-change').filter({ hasText: '.env' })
    await env.getByTestId('ws-tick').check()
    await page.getByTestId('ws-change').filter({ hasText: 'b.txt' }).getByTestId('ws-tick').uncheck()
    await page.getByTestId('commit-title').fill('Add env')
    await page.getByTestId('commit-go').click()
    await expect(page.getByTestId('risk-dialog')).toBeVisible()
    await expect(page.getByTestId('risk-list')).toContainText('.env')
    await page.getByTestId('risk-cancel').click()
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(before)
    await page.getByTestId('commit-go').click()
    await page.getByTestId('risk-ok').click()
    await expect(page.getByTestId('commit-done')).toBeVisible()
    expect(git(dir, 'show', '--name-only', '--format=', 'HEAD')).toBe('.env')
  })

  test('Commit & Push sends the commit to the remote', async ({ page }) => {
    writeFileSync(join(dir, 'b.txt'), 'bee pushed\n')
    await go(page)
    await page.getByTestId('ws-change').filter({ hasText: 'b.txt' }).getByTestId('ws-tick').check()
    await page.getByTestId('ws-change').filter({ hasText: 'new.txt' }).getByTestId('ws-tick').uncheck()
    await page.getByTestId('commit-title').fill('Push me')
    await page.getByTestId('commit-push').click()
    await expect(page.getByTestId('commit-done')).toBeVisible()
    expect(git(bare, 'log', '-1', '--format=%s', 'main')).toBe('Push me')
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(git(bare, 'rev-parse', 'main'))
  })

  test('amend is refused for a pushed commit, and rewrites the message of an unpushed one', async ({ page }) => {
    await go(page)
    await expect(page.getByTestId('commit-amend')).toBeDisabled() // HEAD is on origin/main now
    writeFileSync(join(dir, 'c.txt'), 'see\n')
    git(dir, 'add', 'c.txt')
    git(dir, 'commit', '-q', '-m', 'Local only')
    await page.reload()
    await expect(page.getByTestId('ws-name')).toHaveText('cdemo')
    await expect(page.getByTestId('commit-amend')).toBeEnabled()
    await page.getByTestId('commit-amend').check()
    await page.getByTestId('commit-title').fill('Local only, better words')
    await page.getByTestId('commit-go').click()
    await expect(page.getByTestId('commit-done')).toBeVisible()
    expect(git(dir, 'log', '-1', '--format=%s')).toBe('Local only, better words')
    expect(git(dir, 'rev-list', '--count', 'origin/main..HEAD')).toBe('1') // amended, not added
  })
})
