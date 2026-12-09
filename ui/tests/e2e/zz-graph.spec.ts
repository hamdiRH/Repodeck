import { test, expect, type Page } from '@playwright/test'
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

// "zz": part 2 scans a folder on the shared engine (port 4181), which changes its folder list; this runs after scan.spec.ts.
const TOKEN = 'e2e-token-0123456789'

// ---------- The graph: profile pictures and one label per branch (port 4180) ----------
const MOCK = 'http://127.0.0.1:4180'
const STATE = {
  message: '',
  profiles: [{ id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '' }],
  default: 'a1',
  repos: [{ path: 'C:\\code\\api', name: 'api', github: 'bob/api', ssh: false, account: '', warnings: [], missing: false }],
}
const C = (n: string, author: string, email: string, refs: string[], subject: string) => ({ hash: n.repeat(40), parents: [], author, email, date: new Date().toISOString(), refs, subject, col: 0, lines: [] })
const COMMITS = [
  C('a', 'hamdiRH', '1+hamdiRH@users.noreply.github.com', ['HEAD -> refs/heads/staging', 'refs/remotes/origin/staging'], 'Both places'),
  C('b', 'Ann', 'ann@example.com', ['refs/heads/feat/x'], 'Only here'),
  C('c', 'Copilot', '2+Copilot@users.noreply.github.com', ['refs/remotes/origin/fix/y', 'tag: v1.0'], 'Only on GitHub, and a tag'),
]
const view = (over: Record<string, unknown> = {}) => ({
  view: {
    branch: 'staging', upstream: 'origin/staging', head: 'a'.repeat(40), ahead: 0, behind: 0, operation: '', width: 1, more: false, refs: [], stashes: [],
    changes: [], undo: null,
    commits: COMMITS,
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


test('a branch on this computer and on GitHub is one label; the others show where they live', async ({ page }) => {
  await open(page)
  const rows = page.getByTestId('ws-commit')
  const first = rows.nth(0).getByTestId('ws-chip')
  await expect(first).toHaveCount(1)
  await expect(first.locator('.label-name')).toHaveText('staging')
  await expect(first).toHaveAttribute('data-where', 'both')
  await expect(first.locator('svg[aria-label="Checked out"]')).toHaveCount(1)
  await expect(first.locator('svg[aria-label="On this computer"]')).toHaveCount(1)
  await expect(first.locator('svg[aria-label="On GitHub"]')).toHaveCount(1)
  const second = rows.nth(1).getByTestId('ws-chip')
  await expect(second.locator('.label-name')).toHaveText('feat/x')
  await expect(second).toHaveAttribute('data-where', 'local')
  await expect(second.locator('svg[aria-label="On GitHub"]')).toHaveCount(0)
  const third = rows.nth(2).getByTestId('ws-chip')
  await expect(third.locator('.label-name')).toHaveText(['fix/y', 'v1.0'])
  await expect(third.nth(0)).toHaveAttribute('data-where', 'remote')
  await expect(third.nth(0).locator('svg[aria-label="On this computer"]')).toHaveCount(0)
  await expect(third.nth(1)).toHaveAttribute('data-where', 'tag')
})

test('the dot of a commit is the GitHub picture; without one it is a coloured letter', async ({ page }) => {
  const asked: string[] = []
  await page.route('**/avatar?**', async (r) => {
    const u = new URL(r.request().url()).searchParams.get('u') ?? ''
    asked.push(u)
    if (u === 'hamdiRH') await r.fulfill({ contentType: 'image/png', body: PNG })
    else await r.fulfill({ status: 404, body: 'none' })
  })
  await open(page)
  const nodes = page.getByTestId('graph-node')
  await expect(nodes).toHaveCount(3)
  await expect(nodes.nth(0)).toHaveAttribute('data-picture', 'on')
  await expect(nodes.nth(0).locator('image')).toHaveCount(1)
  await expect(nodes.nth(1)).toHaveAttribute('data-picture', 'off') // no GitHub address: no request
  await expect(nodes.nth(1)).toContainText('A')
  await expect(nodes.nth(2)).toHaveAttribute('data-picture', 'off') // 404: back to the letter
  await expect(nodes.nth(2)).toContainText('C')
  expect(asked).not.toContain('ann')
  expect(asked).toContain('hamdiRH')
})

test('the author name is in the tooltip of the dot and the row', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('graph-node').nth(1).locator('title')).toHaveText('Ann')
  await expect(page.getByTestId('ws-commit').nth(1).locator('.ws-subject')).toHaveAttribute('title', 'Only here (Ann)')
})
