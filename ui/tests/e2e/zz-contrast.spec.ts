import { test, expect, type Page } from '@playwright/test'

// Patch 0076: both themes, every main page. Text must keep 4.5:1 against the colour behind it (3:1 for big text).
const ENGINE = 'http://127.0.0.1:4180'
const TOKEN = 'e2e-token-0123456789'
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, GET, OPTIONS' }
const proj = (path: string, extra: Record<string, unknown> = {}) => ({ path, name: path.split('\\').pop(), github: 'bob/x', ssh: false, account: 'a1', warnings: [], missing: false, ...extra })
const STATE = {
  profiles: [{ id: 'a1', label: 'Personal', username: 'bob', name: 'Bob', email: 'b@x.dev', sshKey: '', color: '#2D6BE0' }, { id: 'a2', label: 'Work', username: 'ann', name: 'Ann', email: 'a@x.dev', sshKey: '', color: '#0E8F8F' }],
  default: 'a1', folders: ['C:\\Code'], repos: [proj('C:\\Code\\a'), proj('C:\\Code\\b', { account: 'a2' }), proj('C:\\Code\\c')],
  terminal: 'auto', cmderPath: '', autostart: false, lang: 'en', version: '0.5.0', buildId: 'build 61 · abc1234', channel: 'stable', welcome: false,
}
const ROUTES = ['dashboard', 'projects', 'accounts', 'settings', 'extensions', 'about']

// Runs inside the page: every visible text node, its colour, and the first solid background behind it.
function probe() {
  const parse = (s: string): [number, number, number, number] | null => { const m = /rgba?\(([^)]+)\)/.exec(s); if (!m) return null; const p = m[1]!.split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0]!, p[1]!, p[2]!, p[3] ?? 1] }
  const lin = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
  const lum = (c: number[]) => 0.2126 * lin(c[0]!) + 0.7152 * lin(c[1]!) + 0.0722 * lin(c[2]!)
  const mix = (f: number[], b: number[]) => { const a = f[3]!; return [f[0]! * a + b[0]! * (1 - a), f[1]! * a + b[1]! * (1 - a), f[2]! * a + b[2]! * (1 - a), 1] }
  const bgOf = (el: Element): number[] => {
    const layers: number[][] = []
    for (let e: Element | null = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c[3]! > 0) { layers.push(c); if (c[3] === 1) break } }
    let out = [255, 255, 255, 1]
    for (const l of layers.reverse()) out = mix(l, out)
    return out
  }
  const bad: string[] = []
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const text = (n.textContent ?? '').trim(); const el = n.parentElement
    // tiles and avatars sit on the colour the person picked for the account, so they are not judged here
    if (!text || !el || el.closest('script,style,.sr-only,[style*="background"]')) continue
    const cs = getComputedStyle(el)
    if (cs.visibility === 'hidden' || cs.display === 'none' || el.getBoundingClientRect().width === 0 || Number(cs.opacity) === 0) continue
    const fg = parse(cs.color); if (!fg) continue
    const bg = bgOf(el); const f = mix(fg, bg)
    const [a, b] = [lum(f), lum(bg)].sort((x, y) => y - x)
    const ratio = (a! + 0.05) / (b! + 0.05)
    const size = parseFloat(cs.fontSize); const big = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700)
    if (ratio < (big ? 3 : 4.5)) bad.push(`${ratio.toFixed(2)} "${text.slice(0, 30)}" <${el.tagName.toLowerCase()} class="${el.className}"> ${cs.color} on rgb(${bg.slice(0, 3).map(Math.round)})`)
  }
  return bad
}

async function open(page: Page, theme: 'light' | 'dark', route: string) {
  await page.addInitScript((th) => { try { localStorage.setItem('repodeck.theme', th) } catch { /* none */ } }, theme)
  await page.route(`${ENGINE}/api/**`, async (r) => {
    const req = r.request()
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS })
    const a = req.url().split('/api/')[1]!
    if (a === 'state') return r.fulfill({ headers: CORS, json: STATE })
    if (a === 'update-check') return r.fulfill({ headers: CORS, json: { enabled: true, current: '0.5.0' } })
    return r.fulfill({ headers: CORS, json: {} })
  })
  await page.goto(`/?engine=${ENGINE}&token=${TOKEN}#/${route}`)
  await expect(page.getByTestId('main')).toBeVisible()
  await page.waitForTimeout(500)
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' })
  await page.evaluate((th) => document.documentElement.setAttribute('data-theme', th), theme)
  await page.waitForTimeout(100)
}

for (const theme of ['light', 'dark'] as const) {
  for (const route of ROUTES) {
    test(`${theme}: ${route} keeps text contrast`, async ({ page }) => {
      await open(page, theme, route)
      if (process.env.SHOT) await page.screenshot({ path: `/tmp/gap/${theme[0]}-${route}.png` })
      const bad = await page.evaluate(probe)
      expect(bad, bad.join('\n')).toEqual([])
    })
  }
}
