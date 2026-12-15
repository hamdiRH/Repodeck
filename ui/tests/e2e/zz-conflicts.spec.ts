import { test, expect, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// "zz": part 2 scans a folder on the shared engine (port 4181), which changes its folder list; this runs after scan.spec.ts.
const TOKEN = 'e2e-token-0123456789'

// ---------- Part 1: the Conflicts screen with answers given by the test (port 4180) ----------
const MOCK = 'http://127.0.0.1:4180'
const STATE = {
  message: '',
  profiles: [{ id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '' }],
  default: 'a1',
  repos: [{ path: 'C:\\code\\api', name: 'api', github: 'bob/api', ssh: false, account: '', warnings: [], missing: false }],
}
const TWO = ['top', '<<<<<<< HEAD', 'ours 1', '=======', 'theirs 1', '>>>>>>> c1', 'middle', '<<<<<<< HEAD', 'ours 2', '=======', 'theirs 2', '>>>>>>> c1', 'end', ''].join('\n')
const ONE = '<<<<<<< HEAD\nmine\n=======\ntheirs\n>>>>>>> c1\n'
const conflictOf = (text: string, over: Record<string, unknown> = {}) => ({ conflict: { text, binary: false, large: false, ours: true, theirs: true, ...over } })

type Sent = { api: string; body: Record<string, any> }
type World = { operation: string; conflicts: string[]; files: Record<string, Record<string, unknown>>; answers: Record<string, Record<string, unknown>[]> }
const world: World = { operation: 'merge', conflicts: [], files: {}, answers: {} }
async function open(page: Page, w: Partial<World> = {}) {
  Object.assign(world, { operation: 'merge', conflicts: ['src/server.go', 'config/app.yaml'], files: { 'src/server.go': conflictOf(TWO), 'config/app.yaml': conflictOf(ONE) }, answers: {} }, w)
  await page.route('**/api/state', (r) => r.fulfill({ json: STATE }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  await page.route('**/api/git-diff', (r) => r.fulfill({ json: { diff: '' } }))
  await page.route('**/api/git-view', (r) => r.fulfill({
    json: { view: {
      branch: 'main', upstream: '', head: 'a'.repeat(40), ahead: 0, behind: 0, operation: world.operation, width: 1, more: false, refs: [], stashes: [], undo: null,
      changes: world.conflicts.map((p) => ({ path: p, orig: '', code: 'U' })),
      commits: [{ hash: 'a'.repeat(40), parents: [], author: 'bob', email: 'b@x.dev', date: new Date().toISOString(), refs: [], subject: 'First', col: 0, lines: [] }],
    } },
  }))
  const sent: Sent[] = []
  await page.route('**/api/git-query', async (r) => {
    const body = r.request().postDataJSON()
    if (body.git.op === 'pulls') { await r.fulfill({ json: { pulls: [], note: '' } }); return } // the left column asks on its own; not what these tests look at
    if (body.git.op === 'pulse') { await r.fulfill({ json: {} }); return } // the screen looks for outside changes on its own
    sent.push({ api: 'git-query', body })
    await r.fulfill({ json: world.files[body.git.file] ?? { problem: { title: 'Not in conflict', help: '', details: '', fixes: [] } } })
  })
  for (const api of ['git-do', 'git-branch', 'git-sync']) {
    await page.route(`**/api/${api}`, async (r) => {
      const body = r.request().postDataJSON()
      sent.push({ api, body })
      const key = `${api}:${body.git.op}`
      const next = world.answers[key]?.shift()
      if (next) { await r.fulfill({ json: next }); return }
      if (api === 'git-do' && body.git.op === 'resolve') world.conflicts = world.conflicts.filter((p) => p !== body.git.file)
      if (api === 'git-branch' || (api === 'git-sync' && body.git.op === 'abort')) world.operation = ''
      await r.fulfill({ json: { message: 'Done' } })
    })
  }
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/workspace?p=${encodeURIComponent('C:\\code\\api')}`)
  await expect(page.getByTestId('conflicts')).toBeVisible()
  return sent
}
const lines = (page: Page, pane: string) => page.getByTestId(pane).locator('.ln span').allTextContents()

test('during a merge the Conflicts screen replaces the panels and says what is going on', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('ws-panels')).toHaveCount(0)
  await expect(page.getByTestId('conflicts-banner')).toContainText('Merging into main')
  await expect(page.getByTestId('conflicts-banner')).toContainText('2 files have conflicts')
  await expect(page.getByTestId('conflicts-file')).toHaveCount(2)
  await expect(page.getByTestId('conflicts-file-name')).toHaveText('src/server.go')
  await expect(page.getByTestId('conflicts-counter')).toHaveText('Conflict 1 of 2')
  await expect(page.getByTestId('conflicts-continue')).toBeDisabled()
  await expect(page.getByTestId('conflicts-continue')).toHaveText('Continue merge (2 files left)')
  await expect(page.getByTestId('conflicts-abort')).toHaveText('Abort merge')
  await expect(page.getByTestId('conflicts-mine-note')).toContainText('also during a rebase')
})

test('the two sides and the result show the current conflict with a little context', async ({ page }) => {
  await open(page)
  expect(await lines(page, 'pane-mine')).toEqual(['top', 'ours 1', 'middle', 'ours 2', 'end'])
  expect(await lines(page, 'pane-theirs')).toEqual(['top', 'theirs 1', 'middle', 'theirs 2', 'end'])
  // nothing decided yet: the result still holds Git's markers for this conflict
  expect(await lines(page, 'pane-result')).toContain('<<<<<<< HEAD')
  await expect(page.getByTestId('mark-solved')).toBeDisabled()
  await expect(page.getByTestId('markers-left')).toContainText('2 conflicts')
})

test('Keep my version, their version and both build the result and move to the next conflict', async ({ page }) => {
  await open(page)
  await page.getByTestId('keep-mine').click()
  await expect(page.getByTestId('conflicts-counter')).toHaveText('Conflict 2 of 2')
  await expect(page.getByTestId('mark-solved')).toBeDisabled()
  await page.getByTestId('keep-both').click()
  await expect(page.getByTestId('markers-left')).toHaveCount(0)
  await expect(page.getByTestId('mark-solved')).toBeEnabled()
  expect(await lines(page, 'pane-result')).toEqual(['top', 'ours 1', 'middle', 'ours 2', 'theirs 2', 'end'])
  // go back and change the first choice
  await page.getByTestId('conflicts-prev').click()
  await expect(page.getByTestId('keep-mine')).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('keep-theirs').click()
  await expect(page.getByTestId('keep-theirs')).toHaveAttribute('aria-pressed', 'true')
  expect(await lines(page, 'pane-result')).toContain('theirs 1')
})

test('Mark file solved sends the finished text, then the file shows as solved', async ({ page }) => {
  const sent = await open(page)
  await page.getByTestId('keep-mine').click()
  await page.getByTestId('keep-theirs').click()
  await page.getByTestId('mark-solved').click()
  await expect(page.getByTestId('conflicts-file')).toHaveCount(2)
  await expect(page.locator('[data-testid="conflicts-file"][data-state="solved"]')).toContainText('src/server.go')
  const w = sent.find((s) => s.api === 'git-do')!
  expect(w.body).toMatchObject({ path: 'C:\\code\\api', git: { op: 'resolve', file: 'src/server.go', mode: 'text', body: 'top\nours 1\nmiddle\ntheirs 2\nend\n', branch: 'main', operation: 'merge' } })
  // the next file is opened
  await expect(page.getByTestId('conflicts-file-name')).toHaveText('config/app.yaml')
  await expect(page.getByTestId('conflicts-continue')).toHaveText('Continue merge (1 file left)')
})

test('when every file is solved Continue is on, and pressing it finishes the merge', async ({ page }) => {
  const sent = await open(page, { conflicts: ['config/app.yaml'], files: { 'config/app.yaml': conflictOf(ONE) } })
  await page.getByTestId('keep-both').click()
  await page.getByTestId('mark-solved').click()
  await expect(page.getByTestId('conflicts-continue')).toBeEnabled()
  await expect(page.getByTestId('conflicts-continue')).toHaveText('Continue merge')
  await page.getByTestId('conflicts-continue').click()
  await expect(page.getByTestId('conflicts')).toHaveCount(0)
  await expect(page.getByTestId('notice-text')).toHaveText('Done')
  await expect(page.getByTestId('ws-panels')).toBeVisible()
  expect(sent.at(-1)).toMatchObject({ api: 'git-branch', body: { git: { op: 'continue', branch: 'main', operation: 'merge' } } })
})

test('a rebase swaps the sides inside Git, but "my version" is still my own work', async ({ page }) => {
  await open(page, { operation: 'rebase', conflicts: ['x'], files: { x: conflictOf('<<<<<<< HEAD\nupstream\n=======\nmy commit\n>>>>>>> abc123 my change\n') } })
  await expect(page.getByTestId('conflicts-banner')).toContainText('Rebasing main')
  await expect(page.getByTestId('conflicts-abort')).toHaveText('Abort rebase')
  expect(await lines(page, 'pane-mine')).toEqual(['my commit'])
  expect(await lines(page, 'pane-theirs')).toEqual(['upstream'])
  await page.getByTestId('keep-mine').click()
  await expect(page.getByTestId('mark-solved')).toBeEnabled()
  expect(await lines(page, 'pane-result')).toEqual(['my commit'])
})

test('Edit by hand starts from the current result; markers must go before the file can be marked solved', async ({ page }) => {
  const sent = await open(page, { conflicts: ['x'], files: { x: conflictOf(ONE) } })
  await page.getByTestId('edit-hand').click()
  await expect(page.getByTestId('hand-text')).toHaveValue(ONE)
  await expect(page.getByTestId('keep-mine')).toHaveCount(0)
  await expect(page.getByTestId('mark-solved')).toBeDisabled()
  await expect(page.getByTestId('markers-left')).toContainText('conflict markers')
  await page.getByTestId('hand-text').fill('my own words\n')
  await expect(page.getByTestId('mark-solved')).toBeEnabled()
  await page.getByTestId('mark-solved').click()
  await expect(page.getByTestId('conflicts-none')).toBeVisible()
  expect(sent.find((s) => s.api === 'git-do')!.body.git).toMatchObject({ mode: 'text', body: 'my own words\n' })
})

test('a refusal from the engine is shown and nothing is marked solved', async ({ page }) => {
  await open(page, { conflicts: ['x'], files: { x: conflictOf(ONE) }, answers: { 'git-do:resolve': [{ problem: { title: 'The file is not solved yet', help: 'It still has markers.', details: '', fixes: [] } }] } })
  await page.getByTestId('keep-mine').click()
  await page.getByTestId('mark-solved').click()
  await expect(page.getByTestId('conflicts-fail')).toContainText('not solved yet')
  await expect(page.locator('[data-testid="conflicts-file"][data-state="solved"]')).toHaveCount(0)
  await expect(page.getByTestId('conflicts-continue')).toBeDisabled()
})

test('a binary file, or one side deleting it, has no markers: only whole-file choices, which send mine or other', async ({ page }) => {
  const sent = await open(page, { conflicts: ['logo.png', 'old.txt'], files: { 'logo.png': conflictOf('', { binary: true }), 'old.txt': conflictOf('still here\n', { theirs: false }) } })
  await expect(page.getByTestId('conflicts-whole')).toContainText('not a text file')
  await expect(page.getByTestId('keep-mine')).toHaveCount(0)
  await page.getByTestId('whole-theirs').click()
  expect(sent.find((s) => s.api === 'git-do')!.body.git).toMatchObject({ op: 'resolve', file: 'logo.png', mode: 'other' })
  await expect(page.getByTestId('conflicts-file-name')).toHaveText('old.txt')
  await expect(page.getByTestId('conflicts-whole')).toContainText('other side deleted this file')
  await page.getByTestId('whole-mine').click()
  expect(sent.filter((s) => s.api === 'git-do').at(-1)!.body.git).toMatchObject({ file: 'old.txt', mode: 'mine' })
})

test('broken markers are not guessed: the file falls back to whole-file choices or "mark solved"', async ({ page }) => {
  const sent = await open(page, { conflicts: ['x'], files: { x: conflictOf('<<<<<<< HEAD\nnever closed\n') } })
  await expect(page.getByTestId('conflicts-whole')).toBeVisible()
  await page.getByTestId('whole-mark').click()
  expect(sent.find((s) => s.api === 'git-do')!.body.git).toMatchObject({ mode: 'mark', file: 'x' })
})

test('Abort asks first, and the safe answer is the default', async ({ page }) => {
  const sent = await open(page)
  await page.getByTestId('conflicts-abort').click()
  await expect(page.getByTestId('abort-dialog')).toContainText('goes back to how it was')
  await expect(page.getByTestId('abort-cancel')).toBeFocused()
  await page.getByTestId('abort-cancel').click()
  expect(sent.filter((s) => s.api === 'git-sync')).toHaveLength(0)
  await page.getByTestId('conflicts-abort').click()
  await page.getByTestId('abort-go').click()
  await expect(page.getByTestId('conflicts')).toHaveCount(0)
  expect(sent.at(-1)).toMatchObject({ api: 'git-sync', body: { git: { op: 'abort', branch: 'main', operation: 'merge' } } })
})

test('"Show the workspace" lets the user look at the history during a merge', async ({ page }) => {
  await open(page)
  await page.getByTestId('conflicts-hide').click()
  await expect(page.getByTestId('ws-panels')).toBeVisible()
  await expect(page.getByTestId('conflicts')).toHaveCount(0)
})

test('Continue that meets the next conflicts (a rebase) shows a warning, not success', async ({ page }) => {
  await open(page, { operation: 'rebase', conflicts: ['x'], files: { x: conflictOf(ONE) }, answers: { 'git-branch:continue': [{ message: 'Conflicts found. Resolve them, then Continue or Abort.' }] } })
  await page.getByTestId('keep-mine').click()
  await page.getByTestId('mark-solved').click()
  await page.getByTestId('conflicts-continue').click()
  await expect(page.getByTestId('notice')).toHaveAttribute('data-tone', 'warn')
})

// ---------- Part 2: real conflicts in real repositories on the real engine (port 4181) ----------
const ENGINE = 'http://127.0.0.1:4181'
const call = async (action: string, body: Record<string, unknown> = {}) => {
  const res = await fetch(`${ENGINE}/api/${action}`, { method: 'POST', headers: { 'X-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const json = (await res.json()) as Record<string, any>
  if (!res.ok) throw new Error(`${action}: ${json.error}`)
  return json
}
const gitRaw = (cwd: string, ...args: string[]) => spawnSync('git', ['-c', 'user.name=Tester', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.editor=true', ...args], { cwd, encoding: 'utf8' })
const git = (cwd: string, ...args: string[]) => {
  const r = gitRaw(cwd, ...args)
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout.trim()
}

test.describe('real engine', () => {
  test.describe.configure({ mode: 'serial' })
  let root = ''
  const make = async (name: string) => {
    const dir = join(root, name)
    mkdirSync(dir)
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'remote', 'add', 'origin', `https://github.com/example/${name}`)
    git(dir, 'config', 'user.name', 'Tester')
    git(dir, 'config', 'user.email', 't@example.com')
    writeFileSync(join(dir, 'a.txt'), 'line1\nbase\nline3\n')
    writeFileSync(join(dir, 'b.txt'), 'b base\n')
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'Base')
    git(dir, 'switch', '-q', '-c', 'other')
    writeFileSync(join(dir, 'a.txt'), 'line1\nTHEIRS\nline3\n')
    writeFileSync(join(dir, 'b.txt'), 'b theirs\n')
    git(dir, 'commit', '-q', '-am', 'Their change')
    git(dir, 'switch', '-q', 'main')
    writeFileSync(join(dir, 'a.txt'), 'line1\nMINE\nline3\n')
    writeFileSync(join(dir, 'b.txt'), 'b mine\n')
    git(dir, 'commit', '-q', '-am', 'My change')
    return dir
  }
  test.beforeAll(async () => { root = realpathSync(mkdtempSync(join(tmpdir(), 'rd-conf-'))) })
  const go = async (page: Page, dir: string, name: string) => {
    await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/workspace?p=${encodeURIComponent(dir)}`)
    await expect(page.getByTestId('ws-name')).toHaveText(name)
  }

  test('a real merge conflict: choose per file, Continue, and the merge commit has both parents', async ({ page }) => {
    const dir = await make('cmerge')
    await call('scan', { folders: [root], depth: 2 })
    expect(gitRaw(dir, 'merge', 'other').status).toBe(1)
    await go(page, dir, 'cmerge')
    await expect(page.getByTestId('conflicts')).toHaveAttribute('data-operation', 'merge')
    await expect(page.getByTestId('conflicts-file')).toHaveCount(2)
    // a.txt: keep both
    await page.getByTestId('conflicts-file').filter({ hasText: 'a.txt' }).getByRole('button').click()
    expect(await lines(page, 'pane-mine')).toContain('MINE')
    expect(await lines(page, 'pane-theirs')).toContain('THEIRS')
    await page.getByTestId('keep-both').click()
    await page.getByTestId('mark-solved').click()
    await expect(page.locator('[data-testid="conflicts-file"][data-state="solved"]')).toContainText('a.txt')
    // b.txt: their whole file
    await expect(page.getByTestId('conflicts-file-name')).toHaveText('b.txt')
    await page.getByTestId('keep-theirs').click()
    await page.getByTestId('mark-solved').click()
    await expect(page.getByTestId('conflicts-continue')).toBeEnabled()
    await page.getByTestId('conflicts-continue').click()
    await expect(page.getByTestId('conflicts')).toHaveCount(0)
    await expect(page.getByTestId('ws-panels')).toBeVisible()
    expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('line1\nMINE\nTHEIRS\nline3\n')
    expect(readFileSync(join(dir, 'b.txt'), 'utf8')).toBe('b theirs\n')
    expect(git(dir, 'log', '-1', '--format=%P').split(' ')).toHaveLength(2)
    expect(git(dir, 'status', '--porcelain')).toBe('')
    expect(git(dir, 'for-each-ref', 'refs/ghm-backup/')).not.toBe('') // the files were saved before they were replaced
  })

  test('a real rebase conflict: "my version" keeps my own commit, not the branch I rebase onto', async ({ page }) => {
    const dir = await make('crebase')
    await call('scan', { folders: [root], depth: 2 })
    expect(gitRaw(dir, 'rebase', 'other').status).toBe(1)
    await go(page, dir, 'crebase')
    await expect(page.getByTestId('conflicts')).toHaveAttribute('data-operation', 'rebase')
    for (const f of ['a.txt', 'b.txt']) {
      await page.getByTestId('conflicts-file').filter({ hasText: f }).getByRole('button').click()
      await expect(page.getByTestId('conflicts-file-name')).toHaveText(f)
      await expect.poll(() => lines(page, 'pane-mine')).toContain(f === 'a.txt' ? 'MINE' : 'b mine') // the pane fills a moment after the file name
      await page.getByTestId('keep-mine').click()
      await page.getByTestId('mark-solved').click()
    }
    await expect(page.getByTestId('conflicts-continue')).toBeEnabled()
    await page.getByTestId('conflicts-continue').click()
    await expect(page.getByTestId('conflicts')).toHaveCount(0)
    expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('line1\nMINE\nline3\n')
    expect(readFileSync(join(dir, 'b.txt'), 'utf8')).toBe('b mine\n')
    expect(git(dir, 'log', '-1', '--format=%s')).toBe('My change')
    expect(git(dir, 'log', '-2', '--format=%s').split('\n')[1]).toBe('Their change')
  })

  test('Edit by hand writes exactly the typed text; a hand-made result with leftover markers is refused by the screen', async ({ page }) => {
    const dir = await make('chand')
    await call('scan', { folders: [root], depth: 2 })
    expect(gitRaw(dir, 'merge', 'other').status).toBe(1)
    await go(page, dir, 'chand')
    await page.getByTestId('edit-hand').click()
    await expect(page.getByTestId('mark-solved')).toBeDisabled()
    await page.getByTestId('hand-text').fill('line1\nMINE and THEIRS\nline3\n')
    await page.getByTestId('mark-solved').click()
    await expect(page.locator('[data-testid="conflicts-file"][data-state="solved"]')).toContainText('a.txt')
    expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('line1\nMINE and THEIRS\nline3\n')
    git(dir, 'merge', '--abort')
  })

  test('Abort puts everything back as it was before the merge', async ({ page }) => {
    const dir = await make('cabort')
    await call('scan', { folders: [root], depth: 2 })
    const before = git(dir, 'rev-parse', 'HEAD')
    expect(gitRaw(dir, 'merge', 'other').status).toBe(1)
    await go(page, dir, 'cabort')
    await page.getByTestId('keep-mine').click()
    await page.getByTestId('mark-solved').click()
    await page.getByTestId('conflicts-abort').click()
    await page.getByTestId('abort-go').click()
    await expect(page.getByTestId('conflicts')).toHaveCount(0)
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(before)
    expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('line1\nMINE\nline3\n')
    expect(existsSync(join(dir, '.git', 'MERGE_HEAD'))).toBe(false)
  })

  test('a file one side deleted shows only whole-file choices; taking my deletion removes it', async ({ page }) => {
    const dir = await make('cdel')
    await call('scan', { folders: [root], depth: 2 })
    git(dir, 'rm', '-q', 'b.txt')
    git(dir, 'commit', '-q', '-m', 'I delete b')
    expect(gitRaw(dir, 'merge', 'other').status).toBe(1)
    await go(page, dir, 'cdel')
    await page.getByTestId('conflicts-file').filter({ hasText: 'b.txt' }).getByRole('button').click()
    await expect(page.getByTestId('conflicts-whole')).toContainText('You deleted this file')
    await page.getByTestId('whole-mine').click()
    await expect(page.locator('[data-testid="conflicts-file"][data-state="solved"]')).toContainText('b.txt')
    expect(existsSync(join(dir, 'b.txt'))).toBe(false)
    git(dir, 'merge', '--abort')
  })
})
