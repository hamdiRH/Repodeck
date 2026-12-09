import { test, expect, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// "zz": part 2 scans a folder on the shared engine (port 4181), which changes its folder list; this runs after scan.spec.ts.
const TOKEN = 'e2e-token-0123456789'

// ---------- Part 1: Console, Apply patch and Pull request with answers given by the test (port 4180) ----------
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
    changes: [], undo: null,
    commits: [{ hash: 'a'.repeat(40), parents: [], author: 'bob', email: 'b@x.dev', date: new Date().toISOString(), refs: ['HEAD -> refs/heads/main'], subject: 'First', col: 0, lines: [] }],
    ...over,
  },
})
type Sent = { api: string; body: Record<string, any> }
const script: Record<string, any[]> = {}
async function open(page: Page, v = view()) {
  for (const k of Object.keys(script)) delete script[k]
  await page.route('**/api/state', (r) => r.fulfill({ json: STATE }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  await page.route('**/api/git-view', (r) => r.fulfill({ json: v }))
  await page.route('**/api/git-diff', (r) => r.fulfill({ json: { diff: '' } }))
  const sent: Sent[] = []
  for (const api of ['git-run', 'git-output', 'git-stop', 'git-patch', 'open']) {
    await page.route(`**/api/${api}`, async (r) => {
      const body = r.request().postDataJSON()
      sent.push({ api, body })
      const next = script[`${api}:${body.git?.op ?? ''}`]?.shift() ?? script[api]?.shift()
      if (next?.__error) return r.fulfill({ status: 500, json: { error: next.__error } })
      await r.fulfill({ json: next ?? (api === 'git-output' ? { text: '', offset: 0, running: false } : { message: 'Done' }) })
    })
  }
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/workspace?p=${encodeURIComponent('C:\\code\\api')}`)
  await expect(page.getByTestId('console-btn')).toBeVisible()
  return sent
}

test('Console, Apply patch and Pull request sit in the header', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('pr-btn')).toHaveText('Pull request')
  await expect(page.getByTestId('patch-btn')).toHaveText('Apply patch')
  await expect(page.getByTestId('console-btn')).toHaveText('Console')
  await expect(page.getByTestId('console')).toHaveCount(0)
})

test('the console says that the safety rules do not apply, runs a command and shows its output', async ({ page }) => {
  const sent = await open(page)
  script['git-run'] = [{ text: '$ echo hi\n', offset: 10, running: true }]
  script['git-output'] = [{ text: '$ echo hi\n', offset: 10, running: true }, { text: 'hi\n', offset: 13, running: false }]
  await page.getByTestId('console-btn').click()
  await expect(page.getByTestId('console-rules')).toContainText('safety rules do not apply')
  await expect(page.getByTestId('console-output')).toContainText('Nothing yet')
  await page.getByTestId('console-input').fill('echo hi')
  await page.getByTestId('console-input').press('Enter')
  await expect(page.getByTestId('console-output')).toContainText('hi')
  await expect(page.getByTestId('console-input')).toHaveValue('')
  await expect(page.getByTestId('console-run')).toBeVisible()
  expect(sent.find((s) => s.api === 'git-run')!.body.git.command).toBe('echo hi')
  // Up brings the last command back
  await page.getByTestId('console-input').press('ArrowUp')
  await expect(page.getByTestId('console-input')).toHaveValue('echo hi')
})

test('a running command can be stopped; an empty or multi-line command is not sent', async ({ page }) => {
  const sent = await open(page)
  script['git-run'] = [{ text: '', offset: 0, running: true }]
  script['git-output'] = Array.from({ length: 5 }, () => ({ text: '', offset: 0, running: true }))
  script['git-stop'] = [{ text: 'stopped\n', offset: 8, running: false }]
  await page.getByTestId('console-btn').click()
  await expect(page.getByTestId('console-run')).toBeDisabled()
  await page.getByTestId('console-input').fill('sleep 60')
  await page.getByTestId('console-run').click()
  await expect(page.getByTestId('console-running')).toBeVisible()
  await expect(page.getByTestId('console-input')).toBeDisabled()
  await page.getByTestId('console-stop').click()
  await expect(page.getByTestId('console-output')).toContainText('stopped')
  expect(sent.some((s) => s.api === 'git-stop')).toBe(true)
})

test('a console that cannot be reached shows a message', async ({ page }) => {
  await open(page)
  script['git-run'] = [{ __error: 'another command is running' }]
  await page.getByTestId('console-btn').click()
  await page.getByTestId('console-input').fill('ls')
  await page.getByTestId('console-input').press('Enter')
  await expect(page.getByTestId('console-error')).toContainText('another command is running')
})

test('Pull request is off without a published branch and opens GitHub otherwise', async ({ page }) => {
  const sent = await open(page)
  await expect(page.getByTestId('pr-btn')).toBeEnabled()
  await page.getByTestId('pr-btn').click()
  await expect(page.getByTestId('notice-text')).toContainText('GitHub is opening')
  expect(sent.find((s) => s.api === 'open')!.body).toMatchObject({ path: 'C:\\code\\api', app: 'pr' })
  const p2 = await page.context().newPage()
  await open(p2, view({ upstream: '' }))
  await expect(p2.getByTestId('pr-btn')).toBeDisabled()
  await expect(p2.getByTestId('pr-btn')).toHaveAttribute('title', /Publish this branch first/)
})

test('a failing Pull request shows the reason', async ({ page }) => {
  await open(page)
  script['open'] = [{ __error: 'this project has no GitHub address' }]
  await page.getByTestId('pr-btn').click()
  await expect(page.getByTestId('notice-text')).toContainText('this project has no GitHub address')
})

test('a patch is checked first, shows its files, and is applied only after the user agrees', async ({ page }) => {
  const sent = await open(page)
  script['git-patch:check'] = [{ message: '', files: ['a.txt', 'dir/b.txt'] }]
  script['git-patch:'] = [{ message: 'Patch applied.' }]
  await page.getByTestId('patch-btn').click()
  await expect(page.getByTestId('patch-apply')).toBeDisabled()
  await page.getByTestId('patch-file').setInputFiles({ name: 'x.patch', mimeType: 'text/plain', buffer: Buffer.from('diff --git a/a.txt b/a.txt\n') })
  await expect(page.getByTestId('patch-ok')).toContainText('changes 2 files')
  await expect(page.getByTestId('patch-files')).toContainText('dir/b.txt')
  expect(sent.filter((s) => s.api === 'git-patch').map((s) => s.body.git.op)).toEqual(['check'])
  await page.getByTestId('patch-apply').click()
  await expect(page.getByTestId('patch-dialog')).toHaveCount(0)
  await expect(page.getByTestId('notice-text')).toHaveText('Patch applied.')
  const last = sent.filter((s) => s.api === 'git-patch').pop()!.body.git
  expect(last.op).toBe('')
  expect(last.name).toBe('x.patch')
  expect(last.branch).toBe('main')
  expect(Buffer.from(last.patch, 'base64').toString()).toContain('diff --git')
})

test('a patch that does not fit shows the problem and cannot be applied; an empty file is refused', async ({ page }) => {
  await open(page)
  script['git-patch:check'] = [{ problem: { title: 'The patch does not fit', help: 'Your files changed.', details: 'error: a.txt: patch does not apply', fixes: [] } }]
  await page.getByTestId('patch-btn').click()
  await page.getByTestId('patch-file').setInputFiles({ name: 'x.patch', mimeType: 'text/plain', buffer: Buffer.from('diff\n') })
  await expect(page.getByTestId('patch-bad')).toContainText('The patch does not fit')
  await expect(page.getByTestId('patch-apply')).toBeDisabled()
  await page.getByTestId('patch-file').setInputFiles({ name: 'e.patch', mimeType: 'text/plain', buffer: Buffer.alloc(0) })
  await expect(page.getByTestId('patch-pick-problem')).toContainText('empty')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('patch-dialog')).toHaveCount(0)
})

test('during a merge, Apply patch is off', async ({ page }) => {
  await open(page, view({ operation: 'merge' }))
  await expect(page.getByTestId('patch-btn')).toBeDisabled()
})

// ---------- Part 2: the real engine (port 4181) ----------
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
  return r.stdout
}

test.describe('real engine', () => {
  test.describe.configure({ mode: 'serial' })
  let dir = ''
  let patchFile = ''
  test.beforeAll(async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'rd-console-')))
    const bare = join(root, 'remote.git')
    dir = join(root, 'cdemo')
    mkdirSync(bare)
    git(bare, 'init', '-q', '--bare', '-b', 'main')
    mkdirSync(dir)
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'remote', 'add', 'origin', 'https://github.com/example/cdemo')
    git(dir, 'config', 'user.name', 'Tester')
    git(dir, 'config', 'user.email', 't@example.com')
    git(dir, 'config', `url.${bare}.insteadOf`, 'https://github.com/example/cdemo')
    writeFileSync(join(dir, 'a.txt'), 'one\n')
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'First commit')
    git(dir, 'push', '-q', '-u', 'origin', 'main')
    // a patch made from a second change, then the change is thrown away so the patch applies cleanly
    writeFileSync(join(dir, 'a.txt'), 'one\ntwo\n')
    patchFile = join(root, 'change.patch')
    writeFileSync(patchFile, git(dir, 'diff'))
    git(dir, 'checkout', '--', 'a.txt')
    await call('scan', { folders: [root], depth: 2 })
  })
  test.afterAll(async () => { await call('remove-project', { path: dir }).catch(() => undefined) })

  const go = async (page: Page) => {
    await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/workspace?p=${encodeURIComponent(dir)}`)
    await expect(page.getByTestId('ws-name')).toHaveText('cdemo')
    await expect(page.getByTestId('console-btn')).toBeVisible()
  }

  test('the console runs a real command and shows what it printed', async ({ page }) => {
    await go(page)
    await page.getByTestId('console-btn').click()
    await page.getByTestId('console-input').fill('git --version')
    await page.getByTestId('console-input').press('Enter')
    await expect(page.getByTestId('console-output')).toContainText('git version')
    await expect(page.getByTestId('console-run')).toBeVisible()
  })

  test('a real patch file is checked, applied and can be undone', async ({ page }) => {
    await go(page)
    await page.getByTestId('patch-btn').click()
    await page.getByTestId('patch-file').setInputFiles(patchFile)
    await expect(page.getByTestId('patch-files')).toContainText('a.txt')
    await page.getByTestId('patch-apply').click()
    await expect(page.getByTestId('patch-dialog')).toHaveCount(0)
    expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('one\ntwo\n')
    await expect(page.getByTestId('undo-btn')).toBeEnabled()
    await expect(page.getByTestId('undo-btn')).toHaveAttribute('title', /patch/i)
    await page.getByTestId('undo-btn').click()
    await page.getByTestId('undo-go').click()
    await expect.poll(() => readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('one\n')
  })

  test('a patch that no longer fits is refused before anything changes', async ({ page }) => {
    writeFileSync(join(dir, 'a.txt'), 'something else\n')
    await go(page)
    await page.getByTestId('patch-btn').click()
    await page.getByTestId('patch-file').setInputFiles(patchFile)
    await expect(page.getByTestId('patch-bad')).toBeVisible()
    await expect(page.getByTestId('patch-apply')).toBeDisabled()
    expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('something else\n')
  })
})
