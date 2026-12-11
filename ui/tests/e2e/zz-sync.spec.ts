import { test, expect, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// "zz": part 2 scans a folder on the shared engine (port 4181), which changes its folder list; this runs after scan.spec.ts.
const TOKEN = 'e2e-token-0123456789'

// ---------- Part 1: Fetch, Pull and Push with answers given by the test (port 4180) ----------
const MOCK = 'http://127.0.0.1:4180'
const STATE = {
  message: '',
  profiles: [{ id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '' }],
  default: 'a1',
  repos: [{ path: 'C:\\code\\api', name: 'api', github: 'bob/api', ssh: false, account: '', warnings: [], missing: false }],
}
const view = (over: Record<string, unknown> = {}) => ({
  view: {
    branch: 'main', upstream: 'origin/main', head: 'a'.repeat(40), ahead: 2, behind: 1, operation: '', width: 1, more: false, refs: [], stashes: [], changes: [],
    commits: [{ hash: 'a'.repeat(40), parents: [], author: 'bob', email: 'b@x.dev', date: new Date().toISOString(), refs: ['HEAD -> refs/heads/main'], subject: 'First', col: 0, lines: [] }],
    ...over,
  },
})
type Sent = { api: string; body: Record<string, any> }
const answers: Record<string, Record<string, unknown>[]> = {}
const fallback: Record<string, unknown> = { message: 'Done' }
async function open(page: Page, v = view(), script: Record<string, Record<string, unknown>[]> = {}) {
  for (const k of Object.keys(answers)) delete answers[k]
  Object.assign(answers, script)
  await page.route('**/api/state', (r) => r.fulfill({ json: STATE }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  await page.route('**/api/git-view', (r) => r.fulfill({ json: v }))
  const sent: Sent[] = []
  for (const api of ['git-sync', 'git-branch']) {
    await page.route(`**/api/${api}`, async (r) => {
      const body = r.request().postDataJSON()
      sent.push({ api, body })
      const next = answers[`${api}:${body.git.op}`]?.shift() ?? fallback
      await r.fulfill({ json: next })
    })
  }
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/workspace?p=${encodeURIComponent('C:\\code\\api')}`)
  await expect(page.getByTestId('sync-push')).toBeVisible()
  return sent
}

test('Fetch, Pull and Push sit in the header; Push is the main button and shows the same counts as the header pills', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('sync-fetch')).toHaveText('Fetch')
  await expect(page.getByTestId('sync-pull')).toHaveText('Pull')
  await expect(page.getByTestId('sync-push')).toHaveText('Push')
  await expect(page.getByTestId('sync-push')).toHaveClass(/btn-primary/)
  await expect(page.getByTestId('ws-ahead')).toHaveText('2 ahead')
  await expect(page.getByTestId('ws-behind')).toHaveText('1 behind')
})

test('each button sends its own action with what the user was looking at, and shows the answer', async ({ page }) => {
  const sent = await open(page, view(), { 'git-sync:fetch': [{ message: 'Fetched' }], 'git-sync:pull': [{ message: 'Pulled' }], 'git-sync:push': [{ message: 'Pushed' }] })
  await page.getByTestId('sync-fetch').click()
  await expect(page.getByTestId('sync-message')).toHaveText('Fetched')
  await page.getByTestId('sync-pull').click()
  await expect(page.getByTestId('sync-message')).toHaveText('Pulled')
  await page.getByTestId('sync-push').click()
  await expect(page.getByTestId('sync-message')).toHaveText('Pushed')
  expect(sent.map((s) => s.body.git.op)).toEqual(['fetch', 'pull', 'push'])
  expect(sent[2]!.body).toMatchObject({ path: 'C:\\code\\api', git: { branch: 'main', operation: '' } })
  await page.getByTestId('sync-dismiss').click()
  await expect(page.getByTestId('sync-status')).toHaveCount(0)
})

test('a branch with no remote branch says Publish', async ({ page }) => {
  await open(page, view({ upstream: '', ahead: 0, behind: 0 }))
  await expect(page.getByTestId('sync-push')).toHaveText('Publish')
  await expect(page.getByTestId('sync-push')).toBeEnabled()
})

test('nothing to push: Push is off and says why; Pull and Fetch still work', async ({ page }) => {
  await open(page, view({ ahead: 0, behind: 0 }))
  await expect(page.getByTestId('sync-push')).toBeDisabled()
  await expect(page.getByTestId('sync-push')).toHaveAttribute('title', /Nothing to push/)
  await expect(page.getByTestId('sync-pull')).toBeEnabled()
  await expect(page.getByTestId('sync-fetch')).toBeEnabled()
})

test('during a merge or on a detached HEAD, Pull and Push are off with a reason; Fetch stays on', async ({ page }) => {
  await open(page, view({ operation: 'merge' }))
  await expect(page.getByTestId('sync-pull')).toBeDisabled()
  await expect(page.getByTestId('sync-push')).toBeDisabled()
  await expect(page.getByTestId('sync-fetch')).toBeEnabled()
  await expect(page.getByTestId('sync-why')).toContainText('operation in progress')
  const p2 = await page.context().newPage()
  await open(p2, view({ branch: '' }))
  await expect(p2.getByTestId('sync-pull')).toBeDisabled()
  await expect(p2.getByTestId('sync-why')).toContainText('Switch to a branch first')
})

test('a pull that finds work on both sides asks: Cancel sends nothing more; Merge and Rebase send their own action', async ({ page }) => {
  const sent = await open(page, view(), { 'git-sync:pull': [{ message: '', diverged: true }, { message: '', diverged: true }, { message: '', diverged: true }], 'git-sync:pull-merge': [{ message: 'Pulled. Restore point: refs/ghm-backup/x' }], 'git-sync:pull-rebase': [{ message: 'Pulled. Restore point: refs/ghm-backup/y' }] })
  await page.getByTestId('sync-pull').click()
  await expect(page.getByTestId('diverged-dialog')).toBeVisible()
  await expect(page.getByTestId('diverged-dialog')).toContainText('main')
  await expect(page.getByTestId('diverged-dialog')).toContainText('restore point')
  await expect(page.getByTestId('diverged-cancel')).toBeFocused() // Enter never picks for the user
  await page.getByTestId('diverged-cancel').click()
  await expect(page.getByTestId('diverged-dialog')).toHaveCount(0)
  expect(sent.map((s) => s.body.git.op)).toEqual(['pull'])
  await page.getByTestId('sync-pull').click()
  await page.getByTestId('diverged-merge').click()
  await expect(page.getByTestId('sync-message')).toContainText('refs/ghm-backup/x')
  await page.getByTestId('sync-pull').click()
  await page.getByTestId('diverged-rebase').click()
  await expect(page.getByTestId('sync-message')).toContainText('refs/ghm-backup/y')
  expect(sent.map((s) => s.body.git.op)).toEqual(['pull', 'pull', 'pull-merge', 'pull', 'pull-rebase'])
})

test('a merge that stops on conflicts is shown as a warning', async ({ page }) => {
  await open(page, view(), { 'git-sync:pull': [{ diverged: true }], 'git-sync:pull-merge': [{ message: 'Conflicts found. Resolve them or abort. Restore point: refs/ghm-backup/z' }] })
  await page.getByTestId('sync-pull').click()
  await page.getByTestId('diverged-merge').click()
  await expect(page.getByTestId('sync-status')).toHaveAttribute('data-tone', 'warn')
  await expect(page.getByTestId('sync-message')).toContainText('Conflicts found')
})

test('a rejected push shows the reason and a "Pull first" button; there is never a force button', async ({ page }) => {
  const sent = await open(page, view(), {
    'git-sync:push': [{ problem: { title: 'The remote has newer work', help: 'Pull first, then push.', details: '! [rejected] main -> main (fetch first)', fixes: [{ id: 'pull', label: 'Pull first' }, { id: 'force', label: 'Force push' }] } }],
    'git-sync:pull': [{ message: 'Pulled' }],
  })
  await page.getByTestId('sync-push').click()
  await expect(page.getByTestId('sync-problem')).toContainText('The remote has newer work')
  await expect(page.getByTestId('sync-problem')).toContainText('rejected')
  await expect(page.getByTestId('fix-force')).toHaveCount(0)
  await page.getByTestId('fix-pull').click()
  await expect(page.getByTestId('sync-message')).toHaveText('Pulled')
  expect(sent.map((s) => s.body.git.op)).toEqual(['push', 'pull'])
})

test('"Stash my changes and try again" stashes first, then repeats the same action', async ({ page }) => {
  const sent = await open(page, view(), {
    'git-sync:pull': [{ problem: { title: 'Your changes would be overwritten', help: 'Put them aside first.', details: '', fixes: [{ id: 'stash-retry', label: 'Stash my changes and try again' }] } }],
  })
  await page.getByTestId('sync-pull').click()
  await page.getByTestId('fix-stash-retry').click()
  await expect(page.getByTestId('sync-message')).toHaveText('Done')
  expect(sent.map((s) => `${s.api}:${s.body.git.op}`)).toEqual(['git-sync:pull', 'git-branch:stash', 'git-sync:pull'])
})

test('"Link to the remote branch and pull" links, then pulls; if linking fails the pull is not tried', async ({ page }) => {
  const fixes = [{ id: 'track-pull', label: 'Link to the remote branch and pull' }]
  const sent = await open(page, view({ upstream: '' }), {
    'git-sync:pull': [{ problem: { title: 'This branch is not linked to a remote branch', help: 'Link them.', details: 'origin/main', fixes } }, { message: 'Done' }, { problem: { title: 'Again', help: '', details: '', fixes } }],
    'git-branch:track-pull': [{ message: 'Linked to origin/main' }, { problem: { title: 'Cannot link', help: 'No such branch.', details: '', fixes: [] } }],
  })
  await page.getByTestId('sync-pull').click()
  await page.getByTestId('fix-track-pull').click()
  await expect(page.getByTestId('sync-message')).toHaveText('Done')
  expect(sent.map((s) => `${s.api}:${s.body.git.op}`)).toEqual(['git-sync:pull', 'git-branch:track-pull', 'git-sync:pull'])
  await page.getByTestId('sync-pull').click()
  await page.getByTestId('fix-track-pull').click()
  await expect(page.getByTestId('sync-problem')).toContainText('Cannot link')
  expect(sent).toHaveLength(5) // the second pull after the failed link was not sent
})

test('"Sign in again" opens the Accounts page; a fix the screen does not know is not shown', async ({ page }) => {
  await open(page, view(), { 'git-sync:push': [{ problem: { title: 'Sign-in needed', help: 'GitHub refused the sign-in.', details: '', fixes: [{ id: 'signin', label: 'Sign in again' }, { id: 'mystery', label: 'Do something strange' }] } }] })
  await page.getByTestId('sync-push').click()
  await expect(page.getByTestId('fix-mystery')).toHaveCount(0)
  await expect(page.getByTestId('fix-signin')).toHaveAttribute('href', '#/accounts')
})

test('an engine refusal is shown in red and the buttons work again', async ({ page }) => {
  await open(page)
  await page.route('**/api/git-sync', (r) => r.fulfill({ status: 400, json: { error: 'the repository changed in the meantime, refresh and try again' } }))
  await page.getByTestId('sync-push').click()
  await expect(page.getByTestId('sync-status')).toHaveAttribute('data-tone', 'bad')
  await expect(page.getByTestId('sync-message')).toContainText('changed in the meantime')
  await expect(page.getByTestId('sync-push')).toBeEnabled()
})

// ---------- Part 2: real pushes and pulls between real repositories on the real engine (port 4181) ----------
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
  let other = ''
  const teammate = (file: string, text: string, msg: string) => { // a second person commits and pushes to the same remote
    git(other, 'pull', '-q', '--ff-only')
    writeFileSync(join(other, file), text)
    git(other, 'add', '.')
    git(other, 'commit', '-q', '-m', msg)
    git(other, 'push', '-q', 'origin', 'main')
  }
  test.beforeAll(async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'rd-sync-')))
    bare = join(root, 'remote.git')
    dir = join(root, 'sdemo')
    other = join(root, 'other')
    mkdirSync(bare)
    git(bare, 'init', '-q', '--bare', '-b', 'main')
    mkdirSync(dir)
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'remote', 'add', 'origin', 'https://github.com/example/sdemo')
    git(dir, 'config', 'user.name', 'Tester')
    git(dir, 'config', 'user.email', 't@example.com')
    git(dir, 'config', `url.${bare}.insteadOf`, 'https://github.com/example/sdemo')
    writeFileSync(join(dir, 'a.txt'), 'one\n')
    writeFileSync(join(dir, 'c.txt'), 'shared\n')
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'First commit')
    git(dir, 'push', '-q', '-u', 'origin', 'main')
    git(root, 'clone', '-q', bare, 'other')
    git(other, 'config', 'user.name', 'Mate')
    git(other, 'config', 'user.email', 'mate@example.com')
    await call('scan', { folders: [root], depth: 2 })
  })
  test.afterAll(async () => { await call('remove-project', { path: dir }).catch(() => undefined) })

  const go = async (page: Page) => {
    await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/workspace?p=${encodeURIComponent(dir)}`)
    await expect(page.getByTestId('ws-name')).toHaveText('sdemo')
    await expect(page.getByTestId('sync-push')).toBeVisible()
  }
  const tip = (repo: string, ref: string) => git(repo, 'rev-parse', ref)

  test('Push sends a new commit to the remote; then there is nothing left to push', async ({ page }) => {
    writeFileSync(join(dir, 'a.txt'), 'one two\n')
    git(dir, 'commit', '-q', '-am', 'Local work')
    await go(page)
    await expect(page.getByTestId('ws-ahead')).toHaveText('1 ahead')
    await page.getByTestId('sync-push').click()
    await expect(page.getByTestId('sync-message')).toHaveText('Pushed')
    expect(tip(bare, 'main')).toBe(tip(dir, 'HEAD'))
    await expect(page.getByTestId('ws-ahead')).toHaveCount(0)
    await expect(page.getByTestId('sync-push')).toBeDisabled()
  })

  test('Fetch only learns about the remote: "1 behind" appears and the folder does not change', async ({ page }) => {
    teammate('b.txt', 'from mate\n', 'Mate adds b')
    const before = tip(dir, 'HEAD')
    await go(page)
    await expect(page.getByTestId('ws-behind')).toHaveCount(0)
    await page.getByTestId('sync-fetch').click()
    await expect(page.getByTestId('sync-message')).toHaveText('Fetched')
    await expect(page.getByTestId('ws-behind')).toHaveText('1 behind')
    expect(tip(dir, 'HEAD')).toBe(before)
  })

  test('Pull brings the new commit in without a merge commit when only the remote moved', async ({ page }) => {
    await go(page)
    await page.getByTestId('sync-pull').click()
    await expect(page.getByTestId('sync-message')).toHaveText('Pulled')
    expect(tip(dir, 'HEAD')).toBe(tip(bare, 'main'))
    expect(readFileSync(join(dir, 'b.txt'), 'utf8')).toBe('from mate\n')
    expect(git(dir, 'log', '-1', '--format=%P').split(' ').filter(Boolean)).toHaveLength(1)
    await expect(page.getByTestId('ws-behind')).toHaveCount(0)
  })

  test('a rejected push explains itself, offers Pull first, and the remote keeps the teammate\'s work (no force)', async ({ page }) => {
    teammate('m.txt', 'mate two\n', 'Mate adds m')
    writeFileSync(join(dir, 'a.txt'), 'mine\n')
    git(dir, 'commit', '-q', '-am', 'My change')
    const mate = tip(bare, 'main')
    await go(page)
    await page.getByTestId('sync-push').click()
    await expect(page.getByTestId('sync-problem')).toBeVisible()
    await expect(page.getByTestId('fix-pull')).toBeVisible()
    await page.getByTestId('problem-close').click() // a long answer from Git opens in its own window first
    await expect(page.getByTestId('sync-problem').getByRole('button', { name: /force/i })).toHaveCount(0)
    expect(tip(bare, 'main')).toBe(mate)
    // "Pull first" finds both sides changed, so the choice appears
    await page.getByTestId('fix-pull').click()
    await expect(page.getByTestId('diverged-dialog')).toBeVisible()
  })

  test('Cancel on the choice changes nothing; Merge keeps both histories and makes a restore point', async ({ page }) => {
    await go(page)
    await page.getByTestId('sync-pull').click()
    await expect(page.getByTestId('diverged-dialog')).toBeVisible()
    const before = tip(dir, 'HEAD')
    await page.getByTestId('diverged-cancel').click()
    expect(tip(dir, 'HEAD')).toBe(before)
    await page.getByTestId('sync-pull').click()
    await page.getByTestId('diverged-merge').click()
    await expect(page.getByTestId('sync-message')).toContainText('Restore point')
    expect(git(dir, 'log', '-1', '--format=%P').split(' ').filter(Boolean)).toHaveLength(2)
    expect(readFileSync(join(dir, 'm.txt'), 'utf8')).toBe('mate two\n')
    expect(git(dir, 'for-each-ref', 'refs/ghm-backup/')).toContain(before)
    // now it can be pushed, normally
    await page.getByTestId('sync-push').click()
    await expect(page.getByTestId('sync-message')).toHaveText('Pushed')
    expect(tip(bare, 'main')).toBe(tip(dir, 'HEAD'))
  })

  test('Rebase puts my commit on top of the remote one and keeps a straight history', async ({ page }) => {
    teammate('r.txt', 'mate three\n', 'Mate adds r')
    writeFileSync(join(dir, 'a.txt'), 'rebased mine\n')
    git(dir, 'commit', '-q', '-am', 'Mine to rebase')
    await go(page)
    await page.getByTestId('sync-pull').click()
    await page.getByTestId('diverged-rebase').click()
    await expect(page.getByTestId('sync-message')).toContainText('Restore point')
    expect(git(dir, 'log', '-1', '--format=%s')).toBe('Mine to rebase')
    expect(git(dir, 'log', '-2', '--format=%s').split('\n')[1]).toBe('Mate adds r')
    expect(git(dir, 'log', '-1', '--format=%P').split(' ').filter(Boolean)).toHaveLength(1)
    await page.getByTestId('sync-push').click()
    await expect(page.getByTestId('sync-message')).toHaveText('Pushed')
    expect(tip(bare, 'main')).toBe(tip(dir, 'HEAD'))
  })

  test('both sides changed the same line: the pull stops on a conflict, shows it, and the screen shows the merge in progress', async ({ page }) => {
    teammate('c.txt', 'mate version\n', 'Mate edits c')
    writeFileSync(join(dir, 'c.txt'), 'my version\n')
    git(dir, 'commit', '-q', '-am', 'I edit c')
    await go(page)
    await page.getByTestId('sync-pull').click()
    await page.getByTestId('diverged-merge').click()
    await expect(page.getByTestId('sync-status')).toHaveAttribute('data-tone', 'warn')
    await expect(page.getByTestId('sync-message')).toContainText('Conflicts found')
    await expect(page.getByTestId('ws-operation')).toContainText('merge')
    await expect(page.getByTestId('sync-pull')).toBeDisabled()
    await expect(page.getByTestId('sync-push')).toBeDisabled()
    git(dir, 'merge', '--abort')
  })

  test('Publish sends a new branch to the remote and links it', async ({ page }) => {
    git(dir, 'switch', '-q', '-c', 'feature/pub')
    writeFileSync(join(dir, 'p.txt'), 'pub\n')
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'Pub work')
    await go(page)
    await expect(page.getByTestId('sync-push')).toHaveText('Publish')
    await page.getByTestId('sync-push').click()
    await expect(page.getByTestId('sync-message')).toHaveText('Pushed')
    expect(git(bare, 'rev-parse', 'feature/pub')).toBe(tip(dir, 'HEAD'))
    expect(git(dir, 'rev-parse', '--abbrev-ref', '@{upstream}')).toBe('origin/feature/pub')
    await expect(page.getByTestId('sync-push')).toHaveText('Push')
    git(dir, 'switch', '-q', 'main')
  })

  test('Pull on a branch with no remote link offers to link it, then pulls', async ({ page }) => {
    git(dir, 'switch', '-q', '-c', 'main2', 'main')
    git(dir, 'push', '-q', 'origin', 'main2') // the remote branch exists, but main2 is not linked to it
    await go(page)
    await page.getByTestId('sync-pull').click()
    await expect(page.getByTestId('fix-track-pull')).toBeVisible()
    await page.getByTestId('fix-track-pull').click()
    await expect(page.getByTestId('sync-status')).toHaveAttribute('data-tone', 'good')
    expect(git(dir, 'rev-parse', '--abbrev-ref', '@{upstream}')).toBe('origin/main2')
    git(dir, 'switch', '-q', 'main')
  })
})
