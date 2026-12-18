import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { makeCss, kebab } from '../../scripts/gen-tokens.mjs'

const root = join(import.meta.dirname, '../..')
const tokens = JSON.parse(readFileSync(join(root, '../docs/design/tokens.json'), 'utf8'))

test('tokens.css matches docs/design/tokens.json', () => {
  assert.equal(readFileSync(join(root, 'src/tokens.css'), 'utf8'), makeCss(tokens))
})

test('kebab names', () => {
  assert.equal(kebab('borderStrong'), 'border-strong')
  assert.equal(kebab('surface2'), 'surface-2')
  assert.equal(kebab('primaryHover'), 'primary-hover')
})

test('light theme defines every colour the dark theme does', () => {
  const css = makeCss(tokens)
  const light = css.slice(css.indexOf('[data-theme="light"]'))
  for (const k of Object.keys(tokens.dark)) assert.ok(light.includes(`--${kebab(k)}:`), k)
})

test('every CSS variable used in the UI is defined', () => {
  const defined = new Set([...readFileSync(join(root, 'src/tokens.css'), 'utf8').matchAll(/^\s+(--[a-z0-9-]+):/gm)].map((m) => m[1]))
  const files = [join(root, 'src/styles.css'), ...readdirSync(join(root, 'src/components')).map((f) => join(root, 'src/components', f))]
  for (const f of files) {
    for (const m of readFileSync(f, 'utf8').matchAll(/var\((--[a-z0-9-]+)/g)) {
      assert.ok(defined.has(m[1]!), `${m[1]} used in ${f} is not defined in tokens.css`)
    }
  }
})

function lum(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!
}
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05) }

test('text colours keep contrast 4.5:1 on bg and surface in both themes', () => {
  for (const theme of ['dark', 'light'] as const) {
    const t = { ...tokens.dark, ...tokens[theme] }
    for (const bg of [t.bg, t.surface]) for (const fg of [t.text, t.muted, t.subtle, t.link]) {
      assert.ok(ratio(fg, bg) >= 4.5, `${theme}: ${fg} on ${bg} = ${ratio(fg, bg).toFixed(2)}`)
    }
  }
})

test('status pills (colour on its own 10 percent tint) keep 4.5:1 on the surface, the second surface and the page in both themes', () => {
  const over = (fg: string, bg: string, a: number) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(fg.slice(i, i + 2), 16) * a + parseInt(bg.slice(i, i + 2), 16) * (1 - a)).toString(16).padStart(2, '0')).join('')
  for (const theme of ['dark', 'light'] as const) {
    const t = { ...tokens.dark, ...tokens[theme] }
    const alpha = theme === 'light' ? 0.1 : 0.12
    for (const k of ['success', 'warning', 'danger', 'info'] as const) for (const base of [t.surface, t.surface2, t.bg]) {
      assert.ok(ratio(t[k], over(t[k], base, alpha)) >= 4.5, `${theme}: ${k} ${t[k]} on its tint over ${base} = ${ratio(t[k], over(t[k], base, alpha)).toFixed(2)}`)
    }
  }
})
