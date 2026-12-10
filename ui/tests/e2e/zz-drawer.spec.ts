import { test, expect, type Page } from '@playwright/test'

// Patch 0046: no page scroll, one bottom drawer (Activity | Console), details window, account in the sidebar. Answers come from the test (port 4180).
const TOKEN = 'e2e-token-0123456789'
const MOCK = 'http://127.0.0.1:4180'
const H1 = '1'.repeat(40)
const now = new Date().toISOString()
const STATE = {
  message: '',
  profiles: [
    { id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '' },
    { id: 'a2', label: 'Work', username: 'bobwork', name: 'Bob W', email: 'w@x.dev', sshKey: '', color: '' },
  ],
  default: 'a1',
  repos: [
    { path: 'C:\\code\\api', name: 'api', github: 'bob/api', ssh: false, account: '', warnings: [], missing: false },
    { path: 'C:\\code\\site', name: 'site', github: 'bobwork/site', ssh: false, account: 'a2', warnings: [], missing: false },
  ],
}
const LONG = Array.from({ length: 30 }, (_, i) => `remote: line ${i} of a long message`).join('\n') + '\nremote:       https://github.com/bob/api/security/secret-scanning/unblock-secret/ABC123.\nremote: docs https://docs.github.com/code-security/secret-scanning/push-protection'
const changes = Array.from({ length: 80 }, (_, i) => ({ path: `src/file${i}.ts`, code: 'M', staged: false }))

async function open(page: Page, repo = 'api', push?: Record<string, unknown>) {
  const sent: Record<string, any>[] = []
  await page.route('**/api/state', (r) => r.fulfill({ json: STATE }))
  await page.route('**/api/git-status', (r) => r.fulfill({ json: { git: {} } }))
  await page.route('**/api/git-view', (r) => r.fulfill({ json: { view: {
    branch: 'main', upstream: 'origin/main', head: H1, ahead: 1, behind: 0, operation: '', width: 1, more: false, refs: [], stashes: [], undo: null, changes,
    commits: Array.from({ length: 60 }, (_, i) => ({ hash: String(i % 10).repeat(40), parents: [], author: 'Ann', email: 'a@x', date: now, refs: [], subject: `Commit ${i}`, col: 0, lines: [] })),
  } } }))
  await page.route('**/api/git-query', (r) => r.fulfill({ json: r.request().postDataJSON().git.op === 'activity' ? { activity: [{ id: 1, command: 'git fetch', started: now, ms: 20, status: 'ok', bytes: 0 }] } : { pulls: [], note: '' } }))
  await page.route('**/api/git-run', (r) => r.fulfill({ json: { text: '$ vitest\n', offset: 9, running: true } }))
  await page.route('**/api/git-output', (r) => r.fulfill({ json: { text: '\u001b[1m\u001b[30m\u001b[46m RUN \u001b[49m\u001b[39m\u001b[22m v5.1.2\n', offset: 40, running: false } }))
  await page.route('**/api/git-sync', (r) => r.fulfill({ json: push ?? { message: 'Done' } }))
  await page.route('**/api/open', (r) => { sent.push(r.request().postDataJSON()); return r.fulfill({ json: { message: 'ok' } }) })
  const p = repo === 'api' ? 'C:\\code\\api' : 'C:\\code\\site'
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/workspace?p=${encodeURIComponent(p)}`)
  await expect(page.getByTestId('ws-panels')).toBeVisible()
  return sent
}

test('the workspace does not scroll as a page; the panels scroll inside', async ({ page }) => {
  await open(page)
  const m = await page.getByTestId('main').evaluate((el: HTMLElement) => ({ over: getComputedStyle(el).overflowY, sh: el.scrollHeight, ch: el.clientHeight }))
  expect(m.over).toBe('hidden')
  expect(m.sh).toBeLessThanOrEqual(m.ch + 1)
  const grid = await page.getByTestId('ws-panels').boundingBox()
  expect(grid!.y + grid!.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  const detail = page.getByTestId('ws-changes-panel')
  expect(await detail.evaluate((el: HTMLElement) => el.scrollHeight > el.clientHeight)).toBe(true) // 80 changes scroll inside the panel
})

test('Activity and Console share one drawer at the bottom, with tabs', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('drawer')).toHaveCount(0)
  await page.getByTestId('activity-btn').click()
  await expect(page.getByTestId('activity')).toBeVisible()
  const d = await page.getByTestId('drawer').boundingBox()
  expect(d!.y + d!.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  const g = await page.getByTestId('ws-panels').boundingBox()
  expect(g!.y + g!.height).toBeLessThanOrEqual(d!.y + 1) // the panels end above the drawer
  await page.getByTestId('drawer-tab-console').click()
  await expect(page.getByTestId('console')).toBeVisible()
  await expect(page.getByTestId('activity')).toHaveCount(0)
  await page.getByTestId('console-btn').click() // the pressed tab's button closes the drawer
  await expect(page.getByTestId('drawer')).toHaveCount(0)
  await page.getByTestId('console-btn').click()
  await page.getByTestId('activity-btn').click()
  await expect(page.getByTestId('activity')).toBeVisible()
  await page.getByTestId('activity-close').click()
  await expect(page.getByTestId('drawer')).toHaveCount(0)
})

test('the drawer can be resized with the keyboard and remembers its height', async ({ page }) => {
  await open(page)
  await page.getByTestId('activity-btn').click()
  const before = (await page.getByTestId('drawer').boundingBox())!.height
  await page.getByTestId('drawer-grip').focus()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  const after = (await page.getByTestId('drawer').boundingBox())!.height
  expect(after).toBe(before + 48)
  await page.reload()
  await page.getByTestId('activity-btn').click()
  expect((await page.getByTestId('drawer').boundingBox())!.height).toBe(after)
})

test('the console is a conversation: colour codes are gone and the answer sits under its command', async ({ page }) => {
  await open(page)
  await page.getByTestId('console-btn').click()
  await page.getByTestId('console-input').fill('vitest')
  await page.getByTestId('console-input').press('Enter')
  await expect(page.getByTestId('console-cmd')).toHaveText('vitest')
  await expect(page.getByTestId('console-answer')).toHaveText(' RUN  v5.1.2')
  await expect(page.getByTestId('console-output')).not.toContainText('[1m')
})

test('a long error opens in a window with its links; a short one stays in the card', async ({ page }) => {
  const sent = await open(page, 'api', { problem: { title: 'GitHub found a secret in your commits', help: 'Remove it, then push again.', details: LONG, fixes: [] } })
  await page.getByTestId('sync-push').click()
  await expect(page.getByTestId('problem-dialog')).toBeVisible()
  await expect(page.getByTestId('problem-details')).toContainText('line 29 of a long message')
  await expect(page.getByTestId('problem-link')).toHaveCount(2)
  await page.getByTestId('problem-link').first().click()
  await expect.poll(() => sent.length).toBe(1)
  expect(sent[0]).toMatchObject({ app: 'link', url: 'https://github.com/bob/api/security/secret-scanning/unblock-secret/ABC123' })
  await page.getByTestId('problem-close').click()
  await expect(page.getByTestId('problem-dialog')).toHaveCount(0)
  // the card stays small and the full text is one button away
  await expect(page.getByTestId('sync-problem')).toContainText('GitHub found a secret')
  await expect(page.getByTestId('sync-problem')).not.toContainText('line 5 of a long message')
  await page.getByTestId('problem-details-btn').click()
  await expect(page.getByTestId('problem-dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('problem-dialog')).toHaveCount(0)
})

test('the sidebar shows the account in use: the project\'s own account, else the default', async ({ page }) => {
  await open(page, 'site')
  await expect(page.getByTestId('side-account-name')).toHaveText('Work')
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/projects`)
  await expect(page.getByTestId('side-account-name')).toHaveText('Personal')
  await page.goto(`/?engine=${MOCK}&token=${TOKEN}#/workspace?p=${encodeURIComponent('C:\\code\\api')}`)
  await expect(page.getByTestId('side-account-name')).toHaveText('Personal')
})
