import { test, expect, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const TOKEN = 'e2e-token-0123456789'
const pick = async (page: Page, name: string) => { await row(page, name).getByTestId('project-select').click() }
const row = (page: Page, name: string) => page.getByTestId('project-row').filter({ has: page.getByTestId('project-name').getByText(name, { exact: true }) })

// ---------- Part 1: status, filters and warnings drawn from answers given by the test (needs Git states that are hard to make) ----------
const MOCK = 'http://127.0.0.1:4180'
const P = (name: string, extra: Record<string, unknown> = {}) => ({ path: `C:\\code\\${name}`, name, github: `bob/${name}`, ssh: false, account: '', warnings: [], missing: false, ...extra })
const MOCK_STATE = {
  message: '',
  profiles: [{ id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '' }, { id: 'a2', label: 'Work', username: 'bob-w', name: 'Bob', email: 'b@w.dev', sshKey: '', color: '' }],
  default: 'a1',
  repos: [P('clean'), P('dirty'), P('behind'), P('ahead', { account: 'a2', warnings: ['Commits here use x@y.z, not b@w.dev'] }), P('gone', { missing: true }), P('broken')],
  favorites: ['C:\\code\\ahead'],
  tags: { 'C:\\code\\dirty': ['wip'], 'C:\\code\\behind': ['wip', 'client'] },
  collections: [{ id: 'c1', name: 'Client', paths: ['C:\\code\\behind', 'C:\\code\\ahead'] }],
}
const g = (o: Record<string, unknown> = {}) => ({ branch: 'main', changed: 0, ahead: 0, behind: 0, upstream: true, error: false, ...o })
const MOCK_GIT = { git: { 'C:\\code\\clean': g(), 'C:\\code\\dirty': g({ changed: 3, branch: 'fix' }), 'C:\\code\\behind': g({ behind: 2 }), 'C:\\code\\ahead': g({ ahead: 1 }), 'C:\\code\\broken': g({ error: true }) } }

async function openMock(page: Page, gitAnswer: () => Promise<unknown> | unknown = () => MOCK_GIT) {
  const calls = { git: 0 }
  await page.route('**/api/state', (r) => r.fulfill({ json: MOCK_STATE }))
  await page.route('**/api/git-status', async (r) => {
    calls.git++
    const a = await gitAnswer()
    if (a && typeof a === 'object' && 'error' in a) await r.fulfill({ status: 400, json: a })
    else await r.fulfill({ json: a as object })
  })
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/projects`)
  await expect(page.getByTestId('project-row')).toHaveCount(6)
  return calls
}

test('with no projects, the page explains the scan and shows no list', async ({ page }) => {
  await page.route('**/api/state', (r) => r.fulfill({ json: { message: '', profiles: [], folders: ['C:\\Users\\you'], scanDepth: 5 } }))
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/projects`)
  await expect(page.getByTestId('projects-empty')).toContainText('No projects yet')
  await expect(page.getByTestId('projects-empty')).toContainText('never changes a project')
  await expect(page.getByTestId('projects-folders')).toHaveText('Looking in 1 folder, up to 5 levels down.')
  await expect(page.getByTestId('projects-toolbar')).toHaveCount(0)
  await expect(page.getByTestId('projects-list')).toHaveCount(0)
})

test.describe('list drawn from known answers', () => {
  test('each project shows its status, branch, account, tags and collections; favourites come first', async ({ page }) => {
    await openMock(page)
    const names = await page.getByTestId('project-name').allTextContents()
    expect(names).toEqual(['ahead', 'broken', 'clean', 'behind', 'dirty', 'gone'].sort((a, b) => (a === 'ahead' ? -1 : b === 'ahead' ? 1 : a.localeCompare(b))))
    await expect(row(page, 'clean').getByTestId('project-status')).toHaveText('Up to date')
    await expect(row(page, 'dirty').getByTestId('project-status')).toHaveText('3 changed')
    await expect(row(page, 'dirty').getByTestId('project-branch')).toHaveText('fix')
    await expect(row(page, 'behind').getByTestId('project-status')).toHaveText('2 to pull')
    await expect(row(page, 'ahead').getByTestId('project-status')).toHaveText('1 to push')
    await expect(row(page, 'gone').getByTestId('project-status')).toHaveText('Folder not found')
    await expect(row(page, 'broken').getByTestId('project-status')).toHaveText('Status unavailable')
    await pick(page, 'clean')
    await expect(page.getByTestId('project-account')).toHaveText('Personal (default)')
    await pick(page, 'ahead')
    await expect(page.getByTestId('project-account')).toHaveText('Work')
    await expect(row(page, 'ahead').getByTestId('project-warnings')).toHaveText('1 warning')
    await expect(row(page, 'behind').getByTestId('project-tag')).toHaveText(['wip', 'client'])
    await expect(row(page, 'behind').getByTestId('project-collection')).toHaveText('Client')
    await expect(row(page, 'ahead').getByTestId('favorite')).toHaveAttribute('aria-pressed', 'true')
    await expect(row(page, 'clean').getByTestId('favorite')).toHaveAttribute('aria-pressed', 'false')
  })

  test('rows say "Checking" until the status arrives', async ({ page }) => {
    let release: (v?: unknown) => void = () => undefined
    const gate = new Promise((r) => { release = r })
    await openMock(page, async () => { await gate; return MOCK_GIT })
    await expect(row(page, 'clean').getByTestId('project-status')).toHaveText('Checking')
    await expect(page.getByTestId('projects-refresh')).toBeDisabled()
    release()
    await expect(row(page, 'clean').getByTestId('project-status')).toHaveText('Up to date')
    await expect(page.getByTestId('projects-refresh')).toBeEnabled()
  })

  test('filters by status, favourites, tag and collection, and Clear brings everything back', async ({ page }) => {
    await openMock(page)
    const shown = page.getByTestId('projects-shown')
    await expect(shown).toHaveText('Showing 6 of 6')
    await page.getByTestId('filter-status').selectOption('changed')
    await expect(page.getByTestId('project-row')).toHaveCount(1)
    await expect(shown).toHaveText('Showing 1 of 6')
    await page.getByTestId('filter-status').selectOption('pull')
    await expect(page.getByTestId('project-name')).toHaveText(['behind'])
    await page.getByTestId('filter-status').selectOption('push')
    await expect(page.getByTestId('project-name')).toHaveText(['ahead'])
    await page.getByTestId('filter-status').selectOption('problem')
    await expect(page.getByTestId('project-name')).toHaveText(['broken', 'gone'])
    await page.getByTestId('filters-clear').click()
    await expect(page.getByTestId('project-row')).toHaveCount(6)
    await page.getByTestId('filter-favorites').click()
    await expect(page.getByTestId('project-name')).toHaveText(['ahead'])
    await page.getByTestId('filter-all').click()
    await page.locator('[data-testid=tag-pick][data-tag=wip]').click()
    await expect(page.getByTestId('project-name')).toHaveText(['behind', 'dirty'])
    await page.locator('[data-testid=collection-pick][data-id=c1]').click()
    await expect(page.getByTestId('project-name')).toHaveText(['behind'])
    await expect(page.getByTestId('collection-delete')).toBeVisible()
    await page.locator('[data-testid=tag-pick][aria-pressed=true]').click()
    await expect(page.getByTestId('project-name')).toHaveText(['ahead', 'behind'])
  })

  test('search finds by name, owner or tag; no match says so', async ({ page }) => {
    await openMock(page)
    await page.getByTestId('projects-search').fill('DIR')
    await expect(page.getByTestId('project-name')).toHaveText(['dirty'])
    await page.getByTestId('projects-search').fill('client')
    await expect(page.getByTestId('project-name')).toHaveText(['behind'])
    await page.getByTestId('projects-search').fill('zzz')
    await expect(page.getByTestId('projects-nomatch')).toBeVisible()
    await expect(page.getByTestId('projects-shown')).toHaveText('Showing 0 of 6')
    await page.getByTestId('filters-clear').click()
    await expect(page.getByTestId('project-row')).toHaveCount(6)
    await expect(page.getByTestId('projects-search')).toHaveValue('')
  })

  test('Refresh asks the engine again; a failed status read is shown and rows keep their data', async ({ page }) => {
    let fail = false
    const calls = await openMock(page, () => (fail ? { error: 'git is not installed' } : MOCK_GIT))
    await expect(row(page, 'dirty').getByTestId('project-status')).toHaveText('3 changed')
    const before = calls.git
    fail = true
    await page.getByTestId('projects-refresh').click()
    await expect(page.getByTestId('status-error')).toContainText('git is not installed')
    expect(calls.git).toBe(before + 1)
    await expect(row(page, 'dirty').getByTestId('project-status')).toHaveText('3 changed')
    fail = false
    await page.getByTestId('projects-refresh').click()
    await expect(page.getByTestId('status-error')).toHaveCount(0)
  })
})

// ---------- Part 2: the real engine saves favourites, tags and collections for real folders ----------
const REAL = 'http://127.0.0.1:4181'
test.describe('with the real engine', () => {
  test.describe.configure({ mode: 'serial' })
  const tag = Date.now().toString(36)
  const names = { clean: `rdp-clean-${tag}`, dirty: `rdp-dirty-${tag}`, other: `rdp-other-${tag}` }
  const git = (cwd: string, ...a: string[]) => {
    const r = spawnSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...a], { cwd, encoding: 'utf8' })
    if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`)
  }
  const make = (root: string, name: string, dirty: boolean) => {
    const dir = join(root, name)
    mkdirSync(dir, { recursive: true })
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'remote', 'add', 'origin', `https://github.com/example/${name}`)
    writeFileSync(join(dir, 'a.txt'), 'x')
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'first')
    if (dirty) { writeFileSync(join(dir, 'b.txt'), 'y'); writeFileSync(join(dir, 'c.txt'), 'z') }
  }
  const state = async () => (await (await fetch(`${REAL}/api/state`, { method: 'POST', headers: { 'X-Token': TOKEN, 'Content-Type': 'application/json' }, body: '{}' })).json()) as { favorites: string[]; tags: Record<string, string[]>; collections: { id: string; name: string; paths: string[] }[]; repos: { path: string; name: string }[] }

  test.beforeAll(async () => {
    const root = mkdtempSync(join(tmpdir(), 'rdp-'))
    make(root, names.clean, false)
    make(root, names.dirty, true)
    make(root, names.other, false)
    const res = await fetch(`${REAL}/api/scan`, { method: 'POST', headers: { 'X-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ folders: [root], depth: 2 }) })
    expect(res.ok).toBe(true)
  })
  test.beforeEach(async ({ page }) => {
    await page.goto(`/?engine=${REAL}&token=${TOKEN}#/projects`)
    await expect(page.getByTestId('engine-status')).toHaveAttribute('data-state', 'connected')
    await page.getByTestId('projects-search').fill(tag) // other tests' projects are not our business
    await expect(page.getByTestId('project-row')).toHaveCount(3)
  })

  test('real Git status: clean, and 2 untracked files counted as changed', async ({ page }) => {
    await expect(row(page, names.clean).getByTestId('project-status')).toHaveText('Up to date')
    await expect(row(page, names.dirty).getByTestId('project-status')).toHaveText('2 changed')
    await expect(row(page, names.clean).getByTestId('project-branch')).toHaveText('main')
    await page.getByTestId('filter-status').selectOption('changed')
    await expect(page.getByTestId('project-name')).toHaveText([names.dirty])
  })

  test('a favourite is saved, listed first and filterable', async ({ page }) => {
    await row(page, names.other).getByTestId('favorite').click()
    await expect(row(page, names.other).getByTestId('favorite')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('project-name').first()).toHaveText(names.other)
    const s = await state()
    expect(s.favorites.some((p) => p.endsWith(names.other))).toBe(true)
    await page.getByTestId('filter-favorites').click()
    await expect(page.getByTestId('project-name')).toHaveText([names.other])
    await page.getByTestId('filter-all').click()
    await row(page, names.other).getByTestId('favorite').click()
    await expect(row(page, names.other).getByTestId('favorite')).toHaveAttribute('aria-pressed', 'false')
  })

  test('tags are saved, shown and used by the tag filter and the search', async ({ page }) => {
    await pick(page, names.clean)
    await page.getByTestId('project-edit').click()
    await page.getByTestId('edit-tags').fill('Work, client-' + tag)
    await page.getByTestId('edit-save').click()
    await expect(page.getByTestId('edit-dialog')).toHaveCount(0)
    await expect(row(page, names.clean).getByTestId('project-tag')).toHaveText(['Work', `client-${tag}`])
    expect(Object.values((await state()).tags).flat()).toContain(`client-${tag}`)
    await page.locator('[data-testid=tag-pick][data-tag=Work]').click()
    await expect(page.getByTestId('project-name')).toHaveText([names.clean])
    await page.locator('[data-testid=tag-pick][aria-pressed=true]').click()
    await page.getByTestId('projects-search').fill(`client-${tag}`)
    await expect(page.getByTestId('project-name')).toHaveText([names.clean])
  })

  test('a bad tag list cannot be saved', async ({ page }) => {
    await pick(page, names.clean)
    await page.getByTestId('project-edit').click()
    await page.getByTestId('edit-tags').fill('x'.repeat(25))
    await expect(page.getByTestId('edit-tags-hint')).toHaveText('A tag can have at most 24 characters.')
    await expect(page.getByTestId('edit-save')).toBeDisabled()
    await page.getByTestId('edit-tags').fill('1,2,3,4,5,6,7,8,9')
    await expect(page.getByTestId('edit-tags-hint')).toHaveText('Use at most 8 tags.')
    await page.getByTestId('edit-cancel').click()
  })

  test('a new collection is made from the dialog, can take a second project, filters, and can be deleted', async ({ page }) => {
    const col = `Team ${tag}`
    await pick(page, names.clean)
    await page.getByTestId('project-edit').click()
    await expect(page.getByTestId('edit-tags')).toHaveValue(new RegExp('Work'))
    await page.getByTestId('edit-new-collection').fill(col)
    await page.getByTestId('edit-save').click()
    await expect(row(page, names.clean).getByTestId('project-collection')).toHaveText(col)
    // add a second project to the existing collection
    await pick(page, names.dirty)
    await page.getByTestId('project-edit').click()
    await page.getByTestId('edit-collection').filter({ hasText: '' }).first().check()
    await page.getByTestId('edit-save').click()
    await expect(row(page, names.dirty).getByTestId('project-collection')).toHaveText(col)
    expect((await state()).collections.find((c) => c.name === col)!.paths).toHaveLength(2)
    // filter by it
    await page.getByTestId('collection-pick').filter({ hasText: col }).click()
    await expect(page.getByTestId('project-name')).toHaveText([names.clean, names.dirty].sort())
    // take one out again
    await pick(page, names.dirty)
    await page.getByTestId('project-edit').click()
    await page.getByTestId('edit-collection').first().uncheck()
    await page.getByTestId('edit-save').click()
    await expect(page.getByTestId('project-name')).toHaveText([names.clean])
    // delete: asked first, nothing happens on Keep it
    await page.getByTestId('collection-delete').click()
    await expect(page.getByTestId('confirm-dialog')).toContainText(`Delete ${col}?`)
    await page.getByTestId('confirm-cancel').click()
    expect((await state()).collections.some((c) => c.name === col)).toBe(true)
    await page.getByTestId('collection-delete').click()
    await page.getByTestId('confirm-ok').click()
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0)
    await expect.poll(async () => (await state()).collections.some((c) => c.name === col)).toBe(false)
    await expect(page.getByTestId('collection-pick').filter({ hasText: col })).toHaveCount(0)
    await expect(page.getByTestId('project-row')).toHaveCount(3) // the projects are all still there
  })

  test('a duplicate collection name is refused with the reason', async ({ page }) => {
    const col = `Dup ${tag}`
    await pick(page, names.clean)
    await page.getByTestId('project-edit').click()
    await page.getByTestId('edit-new-collection').fill(col)
    await page.getByTestId('edit-save').click()
    await expect(page.getByTestId('edit-dialog')).toHaveCount(0)
    await pick(page, names.dirty)
    await page.getByTestId('project-edit').click()
    await page.getByTestId('edit-new-collection').fill(col.toLowerCase())
    await page.getByTestId('edit-save').click()
    await expect(page.getByTestId('edit-error')).toContainText('already exists')
    await expect(page.getByTestId('edit-dialog')).toBeVisible()
  })
})
