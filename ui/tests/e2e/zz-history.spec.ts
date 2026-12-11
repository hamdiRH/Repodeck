import { test, expect, type Page } from '@playwright/test'

// Patch 0047: the unstaged node (WIP), dots of one size, columns you can resize, no SHA column. Answers come from the test (port 4180).
const TOKEN = 'e2e-token-0123456789'
const MOCK = 'http://127.0.0.1:4180'
const now = new Date().toISOString()
const h = (n: number) => String(n).padStart(2, '0').repeat(20)
const STATE = {
  message: '',
  profiles: [{ id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '' }],
  default: 'a1',
  repos: [{ path: 'C:\\code\\api', name: 'api', github: 'bob/api', ssh: false, account: '', warnings: [], missing: false }],
}
const commit = (i: number, over: Record<string, unknown> = {}) => ({ hash: h(i), parents: [], author: 'Ann', email: 'a@x', date: now, refs: i === 1 ? ['HEAD -> refs/heads/main'] : [], subject: `Commit ${i}`, col: 0, lines: [], ...over })

async function open(page: Page, o: { changes?: number; width?: number; commits?: ReturnType<typeof commit>[]; head?: string } = {}) {
  const changes = Array.from({ length: o.changes ?? 0 }, (_, i) => ({ path: `src/f${i}.ts`, code: 'M', staged: false }))
  const commits = o.commits ?? [1, 2, 3, 4].map((i) => commit(i))
  await page.route('**/api/state', (r) => r.fulfill({ json: STATE }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  await page.route('**/api/git-view', (r) => r.fulfill({ json: { view: { branch: 'main', upstream: '', head: o.head ?? h(1), ahead: 0, behind: 0, operation: '', width: o.width ?? 1, more: false, refs: [], stashes: [], undo: null, changes, commits } } }))
  await page.route('**/api/git-query', (r) => r.fulfill({ json: { pulls: [], note: '' } }))
  await page.route('**/api/git-diff', (r) => r.fulfill({ json: { diff: '' } }))
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/workspace?p=${encodeURIComponent('C:\\code\\api')}`)
  await expect(page.getByTestId('ws-commits')).toBeVisible()
}

test('no uncommitted changes: no WIP row; with changes it is the first row, with a count and a dotted line to the current commit', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('ws-wip')).toHaveCount(0)
  await expect(page.getByTestId('ws-commit')).toHaveCount(4)
  await page.unroute('**/api/git-view')
  await page.goto('about:blank')
  await open(page, { changes: 3 })
  await expect(page.getByTestId('ws-wip')).toHaveCount(1)
  await expect(page.getByTestId('ws-wip-text')).toHaveText('3 changes not committed')
  await expect(page.getByTestId('ws-wip-chip')).toHaveText('WIP')
  await expect(page.getByTestId('wip-node')).toHaveCount(1)
  await expect(page.getByTestId('wip-line')).toHaveCount(1) // the current commit is row 1: only its own piece (top to dot)
  const top = await page.getByTestId('ws-wip').boundingBox()
  const first = await page.getByTestId('ws-commit').first().boundingBox()
  expect(top!.y).toBeLessThan(first!.y)
})

test('one change reads in the singular; the WIP row shows the changes panel and the arrow keys walk through it', async ({ page }) => {
  await open(page, { changes: 1 })
  await expect(page.getByTestId('ws-wip-text')).toHaveText('1 change not committed')
  await page.getByTestId('ws-commit').nth(1).locator('.ws-commit-btn').click()
  await expect(page.getByTestId('ws-commit-panel')).toBeVisible()
  await page.getByTestId('ws-wip').locator('.ws-commit-btn').click()
  await expect(page.getByTestId('ws-changes-panel')).toBeVisible()
  await expect(page.getByTestId('ws-wip').locator('.ws-commit-btn')).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('ws-scroll').focus()
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('[data-testid="ws-commit"][data-index="1"] .ws-commit-btn')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('ArrowUp')
  await expect(page.getByTestId('ws-wip').locator('.ws-commit-btn')).toHaveAttribute('aria-pressed', 'true')
})

test('the dotted line runs down to the current commit when it is not the first row', async ({ page }) => {
  await open(page, { changes: 2, head: h(3) })
  await expect(page.getByTestId('wip-line')).toHaveCount(3) // WIP row, commit 1 and 2 (full height), commit 3 (to its dot)
})

test.describe('wide window', () => {
test.use({ viewport: { width: 1900, height: 900 } })
test('the dots keep their size with many branches; the column is cut instead and can be widened', async ({ page }) => {
  await open(page, { width: 12, commits: [commit(1, { col: 11 }), commit(2, { col: 0 })] })
  const r = await page.getByTestId('graph-node').first().locator('circle').first().getAttribute('r')
  expect(r).toBe('13')
  const lane = page.locator('.ws-commit .ws-lane').first()
  const w = (await lane.boundingBox())!.width
  expect(w).toBeLessThan(2 * 14 + 28 * 11) // the column is shorter than the 12 lanes
  const grip = page.getByTestId('col-grip-graph')
  await grip.focus()
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowRight')
  expect((await lane.boundingBox())!.width).toBeGreaterThan(w + 100)
})

test('no SHA column; Branch / tag, Graph, Message and Date can be resized with the keyboard, and the choice is remembered', async ({ page }) => {
  await open(page)
  await expect(page.locator('.ws-cols')).not.toContainText('SHA')
  await expect(page.locator('.ws-cols')).toContainText('Branch / tag')
  await expect(page.locator('.ws-cols')).toContainText('Date')
  const labels = page.locator('.ws-commit .ws-labels').first()
  const date = page.locator('.ws-commit .ws-cell').first()
  const l0 = (await labels.boundingBox())!.width
  const d0 = (await date.boundingBox())!.width
  await page.getByTestId('col-grip-labels').focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  expect((await labels.boundingBox())!.width).toBe(l0 + 32)
  await page.getByTestId('col-grip-date').focus() // the handle after the message: moving right makes the date narrower
  await page.keyboard.press('ArrowRight')
  expect((await date.boundingBox())!.width).toBe(d0 - 16)
  const g0 = (await page.locator('.ws-commit .ws-lane').first().boundingBox())!.width
  await page.getByTestId('col-grip-graph').focus()
  await page.keyboard.press('ArrowRight')
  expect((await page.locator('.ws-commit .ws-lane').first().boundingBox())!.width).toBe(g0 + 16)
  await page.reload()
  await expect(page.getByTestId('ws-commits')).toBeVisible()
  expect((await page.locator('.ws-commit .ws-labels').first().boundingBox())!.width).toBe(l0 + 32)
  // double click puts the usual width back
  await page.getByTestId('col-grip-labels').dblclick()
  expect((await page.locator('.ws-commit .ws-labels').first().boundingBox())!.width).toBe(190)
})
})
