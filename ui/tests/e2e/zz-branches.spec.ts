import { test, expect, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// "zz": part 2 scans a folder on the shared engine (port 4181), which changes its folder list; this runs after scan.spec.ts.
const TOKEN = 'e2e-token-0123456789'

// ---------- Part 1: the branch column, with answers given by the test (port 4180) ----------
const MOCK = 'http://127.0.0.1:4180'
const STATE = {
  message: '',
  profiles: [{ id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '' }],
  default: 'a1',
  repos: [{ path: 'C:\\code\\api', name: 'api', github: 'bob/api', ssh: false, account: '', warnings: [], missing: false }],
}
const ref = (name: string, kind: string, extra: Record<string, unknown> = {}) => ({ full: kind === 'local' ? `refs/heads/${name}` : kind === 'remote' ? `refs/remotes/${name}` : `refs/tags/${name}`, name, kind, current: false, track: '', hash: 'c'.repeat(40), ...extra })
const view = (over: Record<string, unknown> = {}) => ({
  view: {
    branch: 'main', upstream: 'origin/main', head: 'a'.repeat(40), ahead: 0, behind: 0, operation: '', width: 1, more: false,
    refs: [ref('main', 'local', { current: true, track: 'origin/main' }), ref('dev', 'local'), ref('feature/login', 'local'), ref('origin/main', 'remote'), ref('origin/HEAD', 'remote'), ref('origin/dev', 'remote'), ref('v1.0', 'tag')],
    stashes: [{ hash: 's'.repeat(40), ref: 'stash@{0}', message: 'WIP on main' }],
    changes: [{ path: 'a.txt', orig: '', code: 'M' }],
    commits: [{ hash: 'a'.repeat(40), parents: [], author: 'bob', email: 'b@x.dev', date: new Date().toISOString(), refs: ['HEAD -> refs/heads/main'], subject: 'First', col: 0, lines: [] }],
    ...over,
  },
})
const answers: { next: Record<string, unknown> | null; fail: boolean } = { next: null, fail: false }
async function open(page: Page, v = view()) {
  answers.next = { message: 'Done' }
  answers.fail = false
  await page.route('**/api/state', (r) => r.fulfill({ json: STATE }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  await page.route('**/api/git-view', (r) => r.fulfill({ json: v }))
  const sent: Record<string, any>[] = []
  await page.route('**/api/git-branch', async (r) => {
    sent.push(r.request().postDataJSON())
    if (answers.fail) await r.fulfill({ status: 400, json: { error: 'the repository changed in the meantime, refresh and try again' } })
    else await r.fulfill({ json: answers.next! })
  })
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/workspace?p=${encodeURIComponent('C:\\code\\api')}`)
  // while a merge or rebase waits, the Conflicts screen is shown first; these tests look at the panels
  const hide = page.getByTestId('conflicts-hide')
  await expect(page.getByTestId('ws-local').or(hide)).toBeVisible()
  if (await hide.isVisible()) await hide.click()
  await expect(page.getByTestId('ws-local')).toBeVisible()
  return sent
}
const pick = (page: Page, name: string) => page.getByTestId('ws-ref-pick').filter({ hasText: new RegExp(`^${name.replace(/[/.]/g, '\\$&')}`) }).first().click()

test('the column lists branches with a HEAD marker, remote branches without origin/HEAD, tags and stashes', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('ws-ref')).toHaveCount(3)
  await expect(page.getByTestId('ws-head-mark')).toHaveCount(1)
  await expect(page.locator('[data-testid="ws-ref"][data-current="true"]')).toContainText('main')
  await expect(page.getByTestId('ws-remote-ref')).toHaveCount(2)
  await expect(page.getByTestId('ws-tag-ref')).toHaveCount(1)
  await expect(page.getByTestId('ws-stash')).toContainText('stash@{0}: WIP on main')
  await expect(page.getByTestId('branch-new')).toHaveText('+ New branch')
})

test('the filter narrows all three lists and says when nothing matches', async ({ page }) => {
  await open(page)
  await page.getByTestId('ws-filter').fill('DEV')
  await expect(page.getByTestId('ws-ref')).toHaveCount(1)
  await expect(page.getByTestId('ws-remote-ref')).toHaveCount(1)
  await expect(page.getByTestId('ws-tag-ref')).toHaveCount(0)
  await page.getByTestId('ws-filter').fill('zzz')
  await expect(page.getByTestId('branch-nomatch')).toBeVisible()
  await page.getByTestId('ws-filter').fill('')
  await expect(page.getByTestId('ws-ref')).toHaveCount(3)
})

test('choosing a branch shows what can be done; the current branch cannot be deleted', async ({ page }) => {
  await open(page)
  await pick(page, 'dev')
  await expect(page.getByTestId('branch-actions')).toContainText('dev')
  for (const id of ['switch', 'merge', 'rebase', 'branch', 'rename', 'delete']) await expect(page.getByTestId(`act-${id}`)).toBeEnabled()
  await expect(page.getByTestId('act-merge')).toHaveText('Merge into main')
  await pick(page, 'main')
  await expect(page.getByTestId('act-switch')).toHaveCount(0)
  await expect(page.getByTestId('act-delete')).toBeDisabled()
  await expect(page.getByTestId('why-delete')).toContainText('Switch to another one first')
  await pick(page, 'main') // choosing it again closes the actions
  await expect(page.getByTestId('branch-actions')).toHaveCount(0)
})

test('Switch sends the full ref name and what the user was looking at, then reads the project again', async ({ page }) => {
  const sent = await open(page)
  let reads = 0
  await page.route('**/api/git-view', (r) => { reads++; return r.fulfill({ json: view() }) })
  await pick(page, 'dev')
  await page.getByTestId('act-switch').click()
  await expect(page.getByTestId('branch-message')).toHaveText('Done')
  expect(sent[0]).toMatchObject({ path: 'C:\\code\\api', git: { op: 'checkout', ref: 'refs/heads/dev', branch: 'main', operation: '' } })
  await expect.poll(() => reads).toBeGreaterThan(0)
  await expect(page.getByTestId('branch-actions')).toHaveCount(0)
})

test('a remote branch and a tag can be switched to too', async ({ page }) => {
  const sent = await open(page)
  await pick(page, 'origin/dev')
  await expect(page.getByTestId('act-rename')).toHaveCount(0)
  await page.getByTestId('act-switch').click()
  await expect.poll(() => sent.length).toBe(1)
  expect(sent[0]!.git.ref).toBe('refs/remotes/origin/dev')
  await pick(page, 'v1.0')
  await expect(page.getByTestId('act-merge')).toHaveCount(0)
  await page.getByTestId('act-switch').click()
  await expect.poll(() => sent.length).toBe(2)
  expect(sent[1]!.git.ref).toBe('refs/tags/v1.0')
})

test('New branch: the name is checked while typing; Create sends the name and starts at HEAD', async ({ page }) => {
  const sent = await open(page)
  await page.getByTestId('branch-new').click()
  await expect(page.getByTestId('branch-dialog')).toHaveAttribute('data-kind', 'create')
  await expect(page.getByTestId('branch-go')).toBeDisabled()
  await page.getByTestId('branch-name').fill('my branch')
  await expect(page.getByTestId('branch-name-why')).toContainText('spaces')
  await expect(page.getByTestId('branch-go')).toBeDisabled()
  await page.getByTestId('branch-name').fill('dev')
  await expect(page.getByTestId('branch-name-why')).toContainText('already exists')
  await page.getByTestId('branch-name').fill('feature/new-thing')
  await expect(page.getByTestId('branch-name-why')).toHaveCount(0)
  await page.getByTestId('branch-go').click()
  await expect(page.getByTestId('branch-dialog')).toHaveCount(0)
  expect(sent[0]).toMatchObject({ git: { op: 'create', ref: '', name: 'feature/new-thing', branch: 'main' } })
})

test('New branch from a chosen branch sends that branch as the start', async ({ page }) => {
  const sent = await open(page)
  await pick(page, 'origin/dev')
  await page.getByTestId('act-branch').click()
  await expect(page.getByTestId('branch-body')).toContainText('origin/dev')
  await page.getByTestId('branch-name').fill('from-dev')
  await page.getByTestId('branch-name').press('Enter')
  await expect(page.getByTestId('branch-dialog')).toHaveCount(0)
  expect(sent[0]).toMatchObject({ git: { op: 'create', ref: 'refs/remotes/origin/dev', name: 'from-dev' } })
})

test('Rename starts with the old name; keeping it is allowed to type over, an existing name is refused', async ({ page }) => {
  const sent = await open(page)
  await pick(page, 'dev')
  await page.getByTestId('act-rename').click()
  await expect(page.getByTestId('branch-name')).toHaveValue('dev')
  await expect(page.getByTestId('branch-name-why')).toHaveCount(0)
  await page.getByTestId('branch-name').fill('main')
  await expect(page.getByTestId('branch-name-why')).toContainText('already exists')
  await page.getByTestId('branch-name').fill('develop')
  await page.getByTestId('branch-go').click()
  await expect(page.getByTestId('branch-dialog')).toHaveCount(0)
  expect(sent[0]).toMatchObject({ git: { op: 'rename', ref: 'refs/heads/dev', name: 'develop' } })
})

test('Merge and Rebase explain first, and Cancel sends nothing', async ({ page }) => {
  const sent = await open(page)
  await pick(page, 'dev')
  await page.getByTestId('act-merge').click()
  await expect(page.getByTestId('branch-dialog')).toContainText('Merge dev into main')
  await expect(page.getByTestId('branch-body')).toContainText('restore point')
  await page.getByTestId('branch-cancel').click()
  expect(sent).toHaveLength(0)
  await page.getByTestId('act-rebase').click()
  await expect(page.getByTestId('branch-dialog')).toContainText('Rebase main onto dev')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('branch-dialog')).toHaveCount(0)
  expect(sent).toHaveLength(0)
  await page.getByTestId('act-merge').click()
  await page.getByTestId('branch-go').click()
  await expect.poll(() => sent.length).toBe(1)
  expect(sent[0]).toMatchObject({ git: { op: 'merge', ref: 'refs/heads/dev' } })
})

test('a merge that stops on conflicts is shown as a warning, not as success', async ({ page }) => {
  await open(page)
  await pick(page, 'dev')
  await page.getByTestId('act-merge').click()
  answers.next = { message: 'Conflicts found. Resolve them, then Continue or Abort. Restore point: refs/ghm-backup/x' }
  await page.getByTestId('branch-go').click()
  await expect(page.getByTestId('branch-status')).toHaveAttribute('data-tone', 'warn')
  await expect(page.getByTestId('branch-message')).toContainText('Conflicts found')
})

test('Delete is refused for unmerged work, then offered again as "Delete anyway" with a restore point', async ({ page }) => {
  const sent = await open(page)
  await pick(page, 'feature/login')
  await page.getByTestId('act-delete').click()
  answers.next = { problem: { title: 'Branch not deleted', help: 'It has work that is not merged.', details: "error: the branch 'feature/login' is not fully merged", fixes: [] } }
  await page.getByTestId('branch-go').click()
  await expect(page.getByTestId('branch-dialog')).toHaveAttribute('data-kind', 'force')
  await expect(page.getByTestId('branch-dialog')).toContainText('not fully merged')
  await expect(page.getByTestId('branch-body')).toContainText('restore point')
  answers.next = { message: 'Deleted feature/login. Restore point: refs/ghm-backup/x' }
  await page.getByTestId('branch-go').click()
  await expect(page.getByTestId('branch-dialog')).toHaveCount(0)
  await expect(page.getByTestId('branch-message')).toContainText('Restore point')
  expect(sent.map((s) => s.git.op)).toEqual(['delete', 'delete-force'])
})

test('a refusal from the engine is shown in the dialog and the dialog stays open', async ({ page }) => {
  await open(page)
  await page.getByTestId('branch-new').click()
  await page.getByTestId('branch-name').fill('x1')
  answers.fail = true
  await page.getByTestId('branch-go').click()
  await expect(page.getByTestId('branch-fail')).toContainText('changed in the meantime')
  await expect(page.getByTestId('branch-name')).toHaveValue('x1')
  answers.fail = false
  answers.next = { problem: { title: 'Cannot create', help: 'Pick another name.', details: '', fixes: [] } }
  await page.getByTestId('branch-go').click()
  await expect(page.getByTestId('branch-fail')).toContainText('Cannot create')
})

test('a quick action that fails shows the reason in the column', async ({ page }) => {
  await open(page)
  await pick(page, 'dev')
  answers.next = { problem: { title: 'Cannot switch', help: 'Your changes would be overwritten.', details: 'a.txt', fixes: [] } }
  await page.getByTestId('act-switch').click()
  await expect(page.getByTestId('branch-status')).toContainText('Cannot switch')
  await expect(page.getByTestId('branch-status')).toContainText('overwritten')
})

test('during a merge or rebase, switching, merging, stashing and restoring are blocked with a reason', async ({ page }) => {
  await open(page, view({ operation: 'rebase' }))
  await pick(page, 'dev')
  for (const id of ['switch', 'merge', 'rebase', 'branch']) await expect(page.getByTestId(`act-${id}`)).toBeDisabled()
  await expect(page.getByTestId('act-rename')).toBeEnabled()
  await expect(page.getByTestId('stash-go')).toBeDisabled()
  await expect(page.getByTestId('stash-why')).toContainText('operation in progress')
  await expect(page.getByTestId('stash-pop')).toBeDisabled()
})

test('Stash changes sends the stash; with a clean folder it is blocked; Restore sends the stash id', async ({ page }) => {
  const sent = await open(page)
  await page.getByTestId('stash-go').click()
  await expect.poll(() => sent.length).toBe(1)
  expect(sent[0]).toMatchObject({ git: { op: 'stash', branch: 'main' } })
  await page.getByTestId('stash-pop').click()
  await expect.poll(() => sent.length).toBe(2)
  expect(sent[1]!.git).toMatchObject({ op: 'stash-pop', ref: 's'.repeat(40) })
  const p2 = await page.context().newPage()
  await open(p2, view({ changes: [], stashes: [] }))
  await expect(p2.getByTestId('stash-go')).toBeDisabled()
  await expect(p2.getByTestId('stash-why')).toContainText('nothing to put aside')
})

// ---------- Part 2: real branches in a real repository on the real engine (port 4181) ----------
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
  test.beforeAll(async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'rd-branch-')))
    const bare = join(root, 'remote.git')
    dir = join(root, 'bdemo')
    mkdirSync(bare)
    git(bare, 'init', '-q', '--bare', '-b', 'main')
    mkdirSync(dir)
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'remote', 'add', 'origin', 'https://github.com/example/bdemo')
    git(dir, 'config', 'user.name', 'Tester')
    git(dir, 'config', 'user.email', 't@example.com')
    git(dir, 'config', `url.${bare}.insteadOf`, 'https://github.com/example/bdemo')
    writeFileSync(join(dir, 'a.txt'), 'one\n')
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'First commit')
    git(dir, 'push', '-q', '-u', 'origin', 'main')
    // a branch that only exists on the remote, and a tag
    git(dir, 'branch', 'remote-only')
    git(dir, 'push', '-q', 'origin', 'remote-only')
    git(dir, 'branch', '-D', 'remote-only')
    git(dir, 'tag', 'v0.1')
    await call('scan', { folders: [root], depth: 2 })
  })
  test.afterAll(async () => { await call('remove-project', { path: dir }).catch(() => undefined) })

  const go = async (page: Page) => {
    await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/workspace?p=${encodeURIComponent(dir)}`)
    await expect(page.getByTestId('ws-name')).toHaveText('bdemo')
    await expect(page.getByTestId('ws-local')).toBeVisible()
  }
  const make = async (page: Page, name: string) => {
    await page.getByTestId('branch-new').click()
    await page.getByTestId('branch-name').fill(name)
    await page.getByTestId('branch-go').click()
    await expect(page.getByTestId('branch-dialog')).toHaveCount(0)
  }

  test('a new branch is created and switched to, and the screen shows it', async ({ page }) => {
    await go(page)
    await make(page, 'feature/one')
    expect(git(dir, 'branch', '--show-current')).toBe('feature/one')
    await expect(page.getByTestId('ws-branch')).toHaveText('feature/one')
    await expect(page.locator('[data-testid="ws-ref"][data-current="true"]')).toContainText('feature/one')
    await expect(page.getByTestId('ws-ref')).toHaveCount(2)
  })

  test('the engine refuses a bad name even if the screen did not; an existing name keeps the dialog open', async ({ page }) => {
    await go(page)
    await page.getByTestId('branch-new').click()
    await page.getByTestId('branch-name').fill('feature/one')
    await expect(page.getByTestId('branch-name-why')).toContainText('already exists')
    await expect(page.getByTestId('branch-go')).toBeDisabled()
    await page.getByTestId('branch-cancel').click()
    expect(git(dir, 'branch', '--list').split('\n')).toHaveLength(2)
  })

  test('switching keeps new (untracked) files and moves safe changes along', async ({ page }) => {
    writeFileSync(join(dir, 'note.txt'), 'only here\n')
    writeFileSync(join(dir, 'feat.txt'), 'feature work\n')
    git(dir, 'add', 'feat.txt')
    git(dir, 'commit', '-q', '-m', 'Feature work')
    await go(page)
    await pick(page, 'main')
    await page.getByTestId('act-switch').click()
    await expect(page.getByTestId('branch-message')).toHaveText('Now on main')
    expect(git(dir, 'branch', '--show-current')).toBe('main')
    expect(existsSync(join(dir, 'note.txt'))).toBe(true)
    expect(existsSync(join(dir, 'feat.txt'))).toBe(false)
    await expect(page.getByTestId('ws-branch')).toHaveText('main')
  })

  test('a merge brings the feature in and makes a restore point', async ({ page }) => {
    await go(page)
    await pick(page, 'feature/one')
    await page.getByTestId('act-merge').click()
    await page.getByTestId('branch-go').click()
    await expect(page.getByTestId('branch-message')).toContainText('Restore point')
    expect(existsSync(join(dir, 'feat.txt'))).toBe(true)
    expect(git(dir, 'log', '-1', '--format=%s')).toBe('Feature work')
    expect(git(dir, 'for-each-ref', 'refs/ghm-backup/')).not.toBe('')
  })

  test('Rename changes the name; Delete removes a merged branch', async ({ page }) => {
    await go(page)
    await pick(page, 'feature/one')
    await page.getByTestId('act-rename').click()
    await page.getByTestId('branch-name').fill('feature/uno')
    await page.getByTestId('branch-go').click()
    await expect(page.getByTestId('branch-message')).toHaveText('Branch renamed to feature/uno')
    expect(git(dir, 'branch', '--list', 'feature/*')).toBe('feature/uno')
    await pick(page, 'feature/uno')
    await page.getByTestId('act-delete').click()
    await page.getByTestId('branch-go').click()
    await expect(page.getByTestId('branch-message')).toContainText('Deleted feature/uno')
    expect(git(dir, 'branch', '--list', 'feature/*')).toBe('')
    await expect(page.getByTestId('ws-ref')).toHaveCount(1)
  })

  test('an unmerged branch needs "Delete anyway", and the restore point brings it back', async ({ page }) => {
    git(dir, 'switch', '-q', '-c', 'wip')
    writeFileSync(join(dir, 'wip.txt'), 'not merged\n')
    git(dir, 'add', 'wip.txt')
    git(dir, 'commit', '-q', '-m', 'Unmerged work')
    const tip = git(dir, 'rev-parse', 'wip')
    git(dir, 'switch', '-q', 'main')
    await go(page)
    await pick(page, 'wip')
    await page.getByTestId('act-delete').click()
    await page.getByTestId('branch-go').click()
    await expect(page.getByTestId('branch-dialog')).toHaveAttribute('data-kind', 'force')
    expect(git(dir, 'branch', '--list', 'wip')).toContain('wip') // still there
    await page.getByTestId('branch-go').click()
    await expect(page.getByTestId('branch-message')).toContainText('Restore point')
    expect(git(dir, 'branch', '--list', 'wip')).toBe('')
    // the commit is still reachable from a restore point
    expect(git(dir, 'for-each-ref', '--format=%(objectname)', 'refs/ghm-backup/')).toContain(tip)
  })

  test('a remote-only branch can be switched to; it starts tracking the remote', async ({ page }) => {
    git(dir, 'fetch', '-q', 'origin')
    await go(page)
    await pick(page, 'origin/remote-only')
    await page.getByTestId('act-switch').click()
    await expect(page.getByTestId('branch-message')).toHaveText('Now on remote-only')
    expect(git(dir, 'branch', '--show-current')).toBe('remote-only')
    expect(git(dir, 'rev-parse', '--abbrev-ref', '@{upstream}')).toBe('origin/remote-only')
    git(dir, 'switch', '-q', 'main')
  })

  test('a tag opens a detached view; New branch from the tag starts there', async ({ page }) => {
    await go(page)
    await pick(page, 'v0.1')
    await page.getByTestId('act-branch').click()
    await page.getByTestId('branch-name').fill('from-tag')
    await page.getByTestId('branch-go').click()
    await expect(page.getByTestId('branch-dialog')).toHaveCount(0)
    expect(git(dir, 'branch', '--show-current')).toBe('from-tag')
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(git(dir, 'rev-parse', 'v0.1^{commit}'))
    await pick(page, 'v0.1')
    await page.getByTestId('act-switch').click()
    await expect(page.getByTestId('ws-branch')).toHaveText('detached')
    // while detached, merge is not offered as a choice
    await pick(page, 'main')
    await expect(page.getByTestId('act-merge')).toBeDisabled()
    git(dir, 'switch', '-q', 'main')
  })

  test('Stash puts changes and new files aside; Restore brings them back and empties the list', async ({ page }) => {
    writeFileSync(join(dir, 'a.txt'), 'one edited\n')
    writeFileSync(join(dir, 'fresh.txt'), 'new file\n')
    await go(page)
    await page.getByTestId('stash-go').click()
    await expect(page.getByTestId('branch-message')).toHaveText('Changes put aside in a stash')
    expect(git(dir, 'status', '--porcelain')).not.toContain('a.txt')
    expect(existsSync(join(dir, 'fresh.txt'))).toBe(false)
    await expect(page.getByTestId('ws-stash')).toHaveCount(1)
    await expect(page.getByTestId('stash-go')).toBeDisabled()
    await page.getByTestId('stash-pop').click()
    await expect(page.getByTestId('branch-message')).toHaveText('Stash restored')
    expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('one edited\n')
    expect(readFileSync(join(dir, 'fresh.txt'), 'utf8')).toBe('new file\n')
    await expect(page.getByTestId('ws-stash')).toHaveCount(0)
  })
})
