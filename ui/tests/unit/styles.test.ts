import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const css = readFileSync(join(import.meta.dirname, '../../src/styles.css'), 'utf8')

test('styles.css has balanced braces and no broken line', () => {
  assert.equal((css.match(/\{/g) ?? []).length, (css.match(/\}/g) ?? []).length)
  for (const [i, line] of css.split('\n').entries()) // a rule starts with a selector; ": reduce) {" (the broken tail of a media query) does not
    assert.ok(!/^\s*(\)|:\s)/.test(line), `line ${i + 1} starts with a stray character: ${line.slice(0, 40)}`)
})

test('reduced motion is respected', () => {
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*transition: none/)
})

test('every class the Add account dialog uses is styled', () => {
  for (const c of ['modal-backdrop', 'modal', 'modal-head', 'modal-body', 'modal-foot', 'btn', 'btn-primary', 'field', 'methods', 'method', 'keybox', 'row', 'bad', 'good', 'avatar', 'account-list']) assert.match(css, new RegExp(`\\.${c}\\b`), c)
})
