import { test, expect, type Page } from '@playwright/test'

// "zz": part 2 scans a folder on the shared engine (port 4181), which changes its folder list; this runs after scan.spec.ts.
const TOKEN = 'e2e-token-0123456789'

// ---------- Resizable panels with answers given by the test (port 4180) ----------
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
  await expect(page.getByTestId('ws-panels')).toBeVisible()
  return sent
}

const widths = async (page: Page) => page.evaluate(() => {
  const g = document.querySelector('[data-testid="ws-panels"]')!
  const kids = Array.from(g.children).map((c) => c.getBoundingClientRect().width)
  return { left: kids[0]!, mid: kids[2]!, right: kids[4]! }
})
const drag = async (page: Page, id: string, dx: number) => {
  const box = (await page.getByTestId(id).boundingBox())!
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx / 2, y, { steps: 4 })
  await page.mouse.move(x + dx, y, { steps: 4 })
  await page.mouse.up()
}

test('two handles sit between the panels with names and limits', async ({ page }) => {
  await open(page)
  for (const [id, min, max] of [['splitter-left', 200, 420], ['splitter-right', 280, 560]] as const) {
    const h = page.getByTestId(id)
    await expect(h).toHaveAttribute('role', 'separator')
    await expect(h).toHaveAttribute('aria-valuemin', String(min))
    await expect(h).toHaveAttribute('aria-valuemax', String(max))
  }
  await expect(page.getByTestId('splitter-left')).toHaveAttribute('aria-label', 'Resize the branches panel')
  await expect(page.getByTestId('splitter-right')).toHaveAttribute('aria-label', 'Resize the details panel')
})

test('dragging a handle resizes its panel and the middle panel takes the rest', async ({ page }) => {
  await open(page)
  const before = await widths(page)
  await drag(page, 'splitter-left', 60)
  const a = await widths(page)
  expect(Math.round(a.left - before.left)).toBe(60)
  expect(Math.round(a.right)).toBe(Math.round(before.right))
  expect(a.mid).toBeLessThan(before.mid)
  await drag(page, 'splitter-right', -50)
  const b = await widths(page)
  expect(Math.round(b.right - a.right)).toBe(50)
})

test('a panel cannot be made narrower than its minimum', async ({ page }) => {
  await open(page)
  await drag(page, 'splitter-left', -400)
  expect(Math.round((await widths(page)).left)).toBe(200)
  await drag(page, 'splitter-right', 600)
  expect(Math.round((await widths(page)).right)).toBe(280)
})

test('the middle panel never gets narrower than its minimum', async ({ page }) => {
  await open(page)
  await drag(page, 'splitter-left', 400)
  await drag(page, 'splitter-right', -400)
  const w = await widths(page)
  expect(w.mid).toBeGreaterThanOrEqual(359)
})

test('arrow keys resize, Shift makes bigger steps, Enter and double-click go back', async ({ page }) => {
  await open(page)
  const start = await widths(page)
  const h = page.getByTestId('splitter-left')
  await h.focus()
  await page.keyboard.press('ArrowRight')
  expect(Math.round((await widths(page)).left - start.left)).toBe(16)
  await page.keyboard.press('Shift+ArrowRight')
  expect(Math.round((await widths(page)).left - start.left)).toBe(64)
  await page.keyboard.press('ArrowLeft')
  expect(Math.round((await widths(page)).left - start.left)).toBe(48)
  await page.keyboard.press('Enter')
  expect(Math.round((await widths(page)).left)).toBe(236)
  const r = page.getByTestId('splitter-right')
  await r.focus()
  await page.keyboard.press('ArrowLeft')
  expect(Math.round((await widths(page)).right)).toBe(364)
  await r.dblclick()
  expect(Math.round((await widths(page)).right)).toBe(348)
})

test('the sizes are remembered after a reload', async ({ page }) => {
  await open(page)
  await drag(page, 'splitter-left', 50)
  const a = await widths(page)
  await page.reload()
  await expect(page.getByTestId('ws-panels')).toBeVisible()
  expect(Math.round((await widths(page)).left)).toBe(Math.round(a.left))
})
