import { test, expect, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Patch 0068 (board: Workspace-v2) reuses the set-up of 0051: the top bar of the workspace (reference: GitKraken top bar, review point 5). Part 1 mocked (port 4180), part 2 real Git (port 4181).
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
    refs: [ref('main', true), ref('feature/one'), ref('feature/two'), ref('docs/a'), { full: 'refs/remotes/origin/main', name: 'origin/main', kind: 'remote', current: false, track: '', hash: H }],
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


test('the header has small captions over the repository and the branch, and the buttons share the row at 1440 px', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, { stashes: [{ ref: 'stash@{0}', message: 'wip', date: new Date().toISOString(), hash: 'b'.repeat(40) }], changes: [{ path: 'a.go', status: 'M', staged: false }] })
  await expect(page.getByTestId('top-project')).toContainText('REPOSITORY')
  await expect(page.getByTestId('top-branch-pick')).toContainText('BRANCH')
  await expect(page.getByTestId('ws-branch')).toHaveText('main')
  const head = await page.getByTestId('top-project').boundingBox()
  const tools = await page.getByTestId('top-stash').boundingBox()
  expect(Math.abs((head!.y + head!.height / 2) - (tools!.y + tools!.height / 2))).toBeLessThan(40)
})

test('the left panel says how many commits are shown', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('ws-viewing')).toHaveText('Viewing 1')
})

test('Tree groups branches with slashes into folders that fold; List is the way back; the choice is remembered', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('ws-mode-list')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('ws-ref')).toHaveCount(4)
  await page.getByTestId('ws-mode-tree').click()
  await expect(page.getByTestId('ws-folder')).toHaveCount(3) // docs, feature (local) and origin (remote)
  await expect(page.getByTestId('ws-ref')).toHaveCount(4)
  const feature = page.getByTestId('ws-folder').filter({ hasText: 'feature' })
  await expect(feature).toContainText('2')
  await feature.getByTestId('ws-folder-toggle').first().click()
  await expect(feature).toHaveAttribute('data-open', 'false')
  await expect(page.getByTestId('ws-ref')).toHaveCount(2)
  await page.reload()
  await expect(page.getByTestId('ws-mode-tree')).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('ws-mode-list').click()
  await expect(page.getByTestId('ws-folder')).toHaveCount(0)
  await expect(page.getByTestId('ws-ref')).toHaveCount(4)
})

test('in Tree a filter opens every folder and choosing a branch still shows its actions', async ({ page }) => {
  await open(page)
  await page.getByTestId('ws-mode-tree').click()
  await page.getByTestId('ws-folder').filter({ hasText: 'feature' }).getByTestId('ws-folder-toggle').first().click()
  await page.getByTestId('ws-filter').fill('two')
  await expect(page.getByTestId('ws-ref')).toHaveCount(1)
  await page.getByTestId('ws-ref-pick').first().click()
  await expect(page.getByTestId('branch-actions')).toBeVisible()
})

test('the active sidebar item is outlined', async ({ page }) => {
  await open(page)
  const on = page.locator('.nav.on').first()
  await expect(on).toHaveCSS('box-shadow', /inset/)
})
