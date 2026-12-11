import { test, expect, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// "zz": part 2 scans a folder on the shared engine (port 4181), which changes its folder list; this runs after scan.spec.ts.
const TOKEN = 'e2e-token-0123456789'

// ---------- Part 1: Undo, Recover and Discard all with answers given by the test (port 4180) ----------
const MOCK = 'http://127.0.0.1:4180'
const STATE = {
  message: '',
  profiles: [{ id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '' }],
  default: 'a1',
  repos: [{ path: 'C:\\code\\api', name: 'api', github: 'bob/api', ssh: false, account: '', warnings: [], missing: false }],
}
const view = (over: Record<string, unknown> = {}) => ({
  view: {
    branch: 'main', upstream: 'origin/main', head: 'a'.repeat(40), ahead: 0, behind: 0, operation: '', width: 1, more: false, refs: [], stashes: [],
    changes: [{ path: 'a.txt', orig: '', code: 'M' }, { path: 'new.txt', orig: '', code: '?' }],
    undo: { id: 'u1', kind: 'merge', detail: 'dev' },
    commits: [{ hash: 'a'.repeat(40), parents: [], author: 'bob', email: 'b@x.dev', date: new Date().toISOString(), refs: ['HEAD -> refs/heads/main'], subject: 'First', col: 0, lines: [] }],
    ...over,
  },
})
const iso = (ago: number) => new Date(Date.now() - ago).toISOString()
const SAVED = [
  { ref: 'refs/ghm-backup/20261205-100000', when: iso(3600e3), kind: 'files', title: '', files: ['a.txt', 'b.txt', 'c.txt', 'd.txt'], usable: true },
  { ref: 'refs/ghm-backup/20261204-100000', when: iso(86400e3), kind: 'commit', title: 'Deleted branch wip', files: [], usable: true },
  { ref: 'refs/ghm-backup/20261101-100000', when: iso(40 * 86400e3), kind: 'files', title: '', files: ['old.txt'], usable: false },
]
type Sent = { api: string; body: Record<string, any> }
const script: Record<string, Record<string, unknown>[]> = {}
async function open(page: Page, v = view()) {
  for (const k of Object.keys(script)) delete script[k]
  await page.route('**/api/state', (r) => r.fulfill({ json: STATE }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  await page.route('**/api/git-view', (r) => r.fulfill({ json: v }))
  await page.route('**/api/git-diff', (r) => r.fulfill({ json: { diff: '' } }))
  const sent: Sent[] = []
  for (const api of ['git-undo', 'git-discard', 'git-do', 'git-query']) {
    await page.route(`**/api/${api}`, async (r) => {
      const body = r.request().postDataJSON()
      if (api === 'git-query' && body.git.op === 'pulls') { await r.fulfill({ json: { pulls: [], note: '' } }); return } // the left column asks on its own
      if (api === 'git-query' && body.git.op === 'pulse') { await r.fulfill({ json: {} }); return } // the screen looks for outside changes on its own
      sent.push({ api, body })
      const next = script[`${api}:${body.git.op ?? ''}`]?.shift() ?? script[api]?.shift()
      await r.fulfill({ json: next ?? { message: 'Done' } })
    })
  }
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/workspace?p=${encodeURIComponent('C:\\code\\api')}`)
  await expect(page.getByTestId('undo-btn')).toBeVisible()
  const hide = page.getByTestId('conflicts-hide') // a merge or rebase shows the Conflicts screen first; these tests look at the panels
  await expect(page.getByTestId('ws-panels').or(hide)).toBeVisible()
  if (await hide.isVisible()) await hide.click()
  return sent
}

test('Undo and Recover sit in the header; Undo names what it would take back', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('undo-btn')).toHaveText('Undo')
  await expect(page.getByTestId('undo-btn')).toBeEnabled()
  await expect(page.getByTestId('undo-btn')).toHaveAttribute('title', 'Undo the merge of dev')
  await expect(page.getByTestId('recover-btn')).toHaveText('Recover')
})

test('with nothing to undo, Undo is off and says so; during a merge it is off too', async ({ page }) => {
  await open(page, view({ undo: null }))
  await expect(page.getByTestId('undo-btn')).toBeDisabled()
  await expect(page.getByTestId('undo-btn')).toHaveAttribute('title', /nothing to undo/i)
  const p2 = await page.context().newPage()
  await open(p2, view({ operation: 'merge' }))
  await expect(p2.getByTestId('undo-btn')).toBeDisabled()
  await expect(p2.getByTestId('undo-btn')).toHaveAttribute('title', /operation in progress/)
})

test('Undo asks first; Cancel sends nothing; Undo sends the id it was shown', async ({ page }) => {
  const sent = await open(page)
  await page.getByTestId('undo-btn').click()
  await expect(page.getByTestId('undo-dialog')).toContainText('Undo the merge of dev')
  await expect(page.getByTestId('undo-cancel')).toBeFocused()
  await page.getByTestId('undo-cancel').click()
  expect(sent).toHaveLength(0)
  await page.getByTestId('undo-btn').click()
  script['git-undo'] = [{ message: 'Undone. Restore point: refs/ghm-backup/x' }]
  await page.getByTestId('undo-go').click()
  await expect(page.getByTestId('undo-dialog')).toHaveCount(0)
  await expect(page.getByTestId('notice-text')).toContainText('Undone')
  expect(sent[0]).toMatchObject({ api: 'git-undo', body: { path: 'C:\\code\\api', git: { ref: 'u1', branch: 'main', operation: '' } } })
})

test('when the engine refuses an Undo, the reason stays in the window', async ({ page }) => {
  await open(page)
  await page.getByTestId('undo-btn').click()
  script['git-undo'] = [{ problem: { title: 'Cannot undo', help: 'It is already on the remote.', details: '', fixes: [] } }]
  await page.getByTestId('undo-go').click()
  await expect(page.getByTestId('undo-fail')).toContainText('already on the remote')
  await expect(page.getByTestId('undo-dialog')).toBeVisible()
})

test('Discard all names every file, says new files are deleted, and a copy is kept; Cancel sends nothing', async ({ page }) => {
  const sent = await open(page)
  await page.getByTestId('discard-all').click()
  await expect(page.getByTestId('discard-files')).toContainText('a.txt')
  await expect(page.getByTestId('discard-files')).toContainText('new.txt')
  await expect(page.getByTestId('discard-new')).toContainText('1 new files')
  await expect(page.getByTestId('discard-dialog')).toContainText('Recover brings it back')
  await expect(page.getByTestId('discard-cancel')).toBeFocused()
  await page.getByTestId('discard-cancel').click()
  expect(sent).toHaveLength(0)
  await page.getByTestId('discard-all').click()
  script['git-discard'] = [{ message: 'Discarded. A copy is saved in refs/ghm-backup/x' }]
  await page.getByTestId('discard-go').click()
  await expect(page.getByTestId('notice-text')).toContainText('A copy is saved')
  expect(sent[0]).toMatchObject({ api: 'git-discard', body: { git: { files: ['a.txt', 'new.txt'], branch: 'main', operation: '' } } })
})

test('Discard all is off with no changes, during an operation, and with conflicts', async ({ page }) => {
  await open(page, view({ changes: [], undo: null }))
  // with no changes the button is not even offered next to the (empty) list
  await expect(page.getByTestId('discard-all')).toHaveCount(0)
  const p2 = await page.context().newPage()
  await open(p2, view({ operation: 'merge' }))
  await expect(p2.getByTestId('discard-all')).toBeDisabled()
  const p3 = await page.context().newPage()
  await open(p3, view({ changes: [{ path: 'a.txt', orig: '', code: 'U' }] }))
  await expect(p3.getByTestId('discard-all')).toBeDisabled()
  await expect(p3.getByTestId('discard-all')).toHaveAttribute('title', /conflicts/)
})

test('Recover lists the saved copies, newest first, with a short summary', async ({ page }) => {
  await open(page)
  script['git-query:saved'] = [{ saved: SAVED }]
  await page.getByTestId('recover-btn').click()
  await expect(page.getByTestId('recover-item')).toHaveCount(3)
  await expect(page.getByTestId('recover-title').nth(0)).toHaveText('a.txt, b.txt, c.txt and 1 more')
  await expect(page.getByTestId('recover-item').nth(1)).toHaveAttribute('data-kind', 'commit')
  await expect(page.getByTestId('recover-title').nth(1)).toHaveText('Deleted branch wip')
  await expect(page.getByTestId('recover-restore').nth(2)).toBeDisabled()
})

test('Recover says when there is nothing, and shows an error if the list cannot be read', async ({ page }) => {
  await open(page)
  script['git-query:saved'] = [{ saved: [] }]
  await page.getByTestId('recover-btn').click()
  await expect(page.getByTestId('recover-empty')).toBeVisible()
  await expect(page.getByTestId('recover-old')).toBeDisabled()
  await page.getByTestId('recover-close').click()
  await page.route('**/api/git-query', (r) => r.fulfill({ status: 500, json: { error: 'cannot read the repository' } }))
  await page.getByTestId('recover-btn').click()
  await expect(page.getByTestId('recover-error')).toContainText('cannot read')
})

test('Show opens the saved files as a diff and a second click closes it', async ({ page }) => {
  const sent = await open(page)
  script['git-query:saved'] = [{ saved: SAVED }]
  script['git-query:saved-show'] = [{ diff: 'diff a.txt\n+hello\n-bye\n' }]
  await page.getByTestId('recover-btn').click()
  await page.getByTestId('recover-show').first().click()
  await expect(page.getByTestId('recover-diff')).toContainText('+hello')
  expect(sent.at(-1)!.body.git).toMatchObject({ op: 'saved-show', ref: SAVED[0]!.ref })
  await page.getByTestId('recover-show').first().click()
  await expect(page.getByTestId('recover-diff')).toHaveCount(0)
})

test('Restore and Delete send the copy they belong to, then read the list again', async ({ page }) => {
  const sent = await open(page)
  script['git-query:saved'] = [{ saved: SAVED }, { saved: SAVED.slice(1) }, { saved: SAVED.slice(2) }]
  script['git-do:saved-restore'] = [{ message: 'Files restored' }]
  script['git-do:saved-delete'] = [{ message: 'Copy deleted' }]
  await page.getByTestId('recover-btn').click()
  await page.getByTestId('recover-restore').first().click()
  await expect(page.getByTestId('recover-result')).toContainText('Files restored')
  await expect(page.getByTestId('recover-item')).toHaveCount(2)
  await page.getByTestId('recover-delete').first().click()
  await expect(page.getByTestId('recover-result')).toContainText('Copy deleted')
  await expect(page.getByTestId('recover-item')).toHaveCount(1)
  const writes = sent.filter((s) => s.api === 'git-do')
  expect(writes[0]!.body.git).toMatchObject({ op: 'saved-restore', ref: SAVED[0]!.ref, branch: 'main', operation: '' })
  expect(writes[1]!.body.git).toMatchObject({ op: 'saved-delete', ref: SAVED[1]!.ref })
})

test('"Delete copies older than a month" sends an empty ref; a refusal shows in the window', async ({ page }) => {
  const sent = await open(page)
  script['git-query:saved'] = [{ saved: SAVED }, { saved: SAVED }]
  script['git-do:saved-delete'] = [{ problem: { title: 'Could not delete', help: 'Try again.', details: '', fixes: [] } }]
  await page.getByTestId('recover-btn').click()
  await page.getByTestId('recover-old').click()
  await expect(page.getByTestId('recover-result')).toContainText('Could not delete')
  expect(sent.at(-1)!.body.git).toMatchObject({ op: 'saved-delete', ref: '' })
})

// ---------- Part 2: real undo, discard and recover in a real repository on the real engine (port 4181) ----------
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
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'rd-undo-')))
    const bare = join(root, 'remote.git')
    dir = join(root, 'udemo')
    mkdirSync(bare)
    git(bare, 'init', '-q', '--bare', '-b', 'main')
    mkdirSync(dir)
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'remote', 'add', 'origin', 'https://github.com/example/udemo')
    git(dir, 'config', 'user.name', 'Tester')
    git(dir, 'config', 'user.email', 't@example.com')
    git(dir, 'config', `url.${bare}.insteadOf`, 'https://github.com/example/udemo')
    writeFileSync(join(dir, 'a.txt'), 'one\n')
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'First commit')
    git(dir, 'push', '-q', '-u', 'origin', 'main')
    await call('scan', { folders: [root], depth: 2 })
  })
  test.afterAll(async () => { await call('remove-project', { path: dir }).catch(() => undefined) })

  const go = async (page: Page) => {
    await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/workspace?p=${encodeURIComponent(dir)}`)
    await expect(page.getByTestId('ws-name')).toHaveText('udemo')
    await expect(page.getByTestId('undo-btn')).toBeVisible()
  }

  test('a fresh project has nothing to undo', async ({ page }) => {
    await go(page)
    await expect(page.getByTestId('undo-btn')).toBeDisabled()
  })

  test('Undo takes back the last commit and keeps the files', async ({ page }) => {
    writeFileSync(join(dir, 'x.txt'), 'x\n')
    await call('git-commit', { path: dir, git: { title: 'Undo me', files: ['x.txt'], confirmed: true, branch: 'main', operation: '' } })
    const before = git(dir, 'rev-parse', 'HEAD~1')
    await go(page)
    await expect(page.getByTestId('undo-btn')).toBeEnabled()
    await expect(page.getByTestId('undo-btn')).toHaveAttribute('title', 'Undo the commit')
    await page.getByTestId('undo-btn').click()
    await page.getByTestId('undo-go').click()
    await expect(page.getByTestId('notice')).toHaveAttribute('data-tone', 'good')
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(before)
    expect(readFileSync(join(dir, 'x.txt'), 'utf8')).toBe('x\n')
    await expect(page.getByTestId('undo-btn')).toBeDisabled()
    git(dir, 'add', 'x.txt')
    git(dir, 'commit', '-q', '-m', 'Keep x')
    git(dir, 'push', '-q', 'origin', 'main')
  })

  test('Undo refuses a commit that is already on the remote, and says why', async ({ page }) => {
    writeFileSync(join(dir, 'y.txt'), 'y\n')
    await call('git-commit', { path: dir, git: { title: 'Pushed commit', files: ['y.txt'], confirmed: true, push: true, branch: 'main', operation: '' } })
    const tip = git(dir, 'rev-parse', 'HEAD')
    await go(page)
    await page.getByTestId('undo-btn').click()
    await page.getByTestId('undo-go').click()
    await expect(page.getByTestId('undo-fail')).toContainText(/remote|push/i)
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(tip)
  })

  test('Discard all returns tracked files and deletes new ones; the copy is saved and listed in Recover', async ({ page }) => {
    writeFileSync(join(dir, 'a.txt'), 'edited\n')
    writeFileSync(join(dir, 'n.txt'), 'brand new\n')
    await go(page)
    await page.getByTestId('discard-all').click()
    await expect(page.getByTestId('discard-files')).toContainText('n.txt')
    await page.getByTestId('discard-cancel').click()
    expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('edited\n')
    await page.getByTestId('discard-all').click()
    await page.getByTestId('discard-go').click()
    await expect(page.getByTestId('notice-text')).toContainText('A copy is saved')
    expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('one\n')
    expect(existsSync(join(dir, 'n.txt'))).toBe(false)
    await expect(page.getByTestId('ws-clean')).toBeVisible()
    await page.getByTestId('recover-btn').click()
    await expect(page.getByTestId('recover-item').first()).toHaveAttribute('data-kind', 'files')
    await expect(page.getByTestId('recover-title').first()).toContainText('n.txt')
  })

  test('Recover shows what was saved, then Restore puts the files back', async ({ page }) => {
    await go(page)
    await page.getByTestId('recover-btn').click()
    await page.getByTestId('recover-show').first().click()
    await expect(page.getByTestId('recover-diff')).toContainText('brand new')
    await page.getByTestId('recover-restore').first().click()
    await expect(page.getByTestId('recover-result')).toHaveAttribute('data-tone', 'good')
    expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('edited\n')
    expect(readFileSync(join(dir, 'n.txt'), 'utf8')).toBe('brand new\n')
  })

  test('Undo takes back a discard, and a saved copy can be deleted', async ({ page }) => {
    await go(page)
    await page.getByTestId('discard-all').click()
    await page.getByTestId('discard-go').click()
    await expect(page.getByTestId('notice')).toHaveAttribute('data-tone', 'good')
    expect(existsSync(join(dir, 'n.txt'))).toBe(false)
    await expect(page.getByTestId('undo-btn')).toHaveAttribute('title', /discard/i)
    await page.getByTestId('undo-btn').click()
    await page.getByTestId('undo-go').click()
    await expect(page.getByTestId('undo-dialog')).toHaveCount(0) // the old notice must not be mistaken for the new one
    await expect(page.getByTestId('notice')).toHaveAttribute('data-tone', 'good')
    expect(readFileSync(join(dir, 'n.txt'), 'utf8')).toBe('brand new\n')
    // a new discard leaves a new copy, which can be deleted from Recover
    await page.getByTestId('discard-all').click()
    await page.getByTestId('discard-go').click()
    await expect(page.getByTestId('notice')).toHaveAttribute('data-tone', 'good')
    await page.getByTestId('recover-btn').click()
    await expect(page.getByTestId('recover-item').first()).toBeVisible()
    const n = await page.getByTestId('recover-item').count()
    expect(n).toBeGreaterThan(0)
    await page.getByTestId('recover-delete').first().click()
    await expect(page.getByTestId('recover-item')).toHaveCount(n - 1)
  })

  test('a deleted branch comes back with Undo', async ({ page }) => {
    git(dir, 'checkout', '-q', '-f', '.') // clean again
    git(dir, 'clean', '-q', '-fd')
    git(dir, 'branch', 'gone')
    await go(page)
    await page.getByTestId('ws-ref-pick').filter({ hasText: /^gone/ }).click()
    await page.getByTestId('act-delete').click()
    await page.getByTestId('branch-go').click()
    await expect(page.getByTestId('branch-message')).toContainText('Deleted')
    expect(git(dir, 'branch', '--list', 'gone')).toBe('')
    await page.getByTestId('undo-btn').click()
    await page.getByTestId('undo-go').click()
    await expect(page.getByTestId('undo-dialog')).toHaveCount(0)
    await expect(page.getByTestId('notice')).toHaveAttribute('data-tone', 'good')
    expect(git(dir, 'branch', '--list', 'gone')).toContain('gone')
  })
})
