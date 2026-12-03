import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { en } from '../../src/i18n/en'
import { t, tn, hasKey, registerLocale, setLocale, getLocale, type TextKey } from '../../src/i18n'

const src = join(import.meta.dirname, '../../src')
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]))
const code = files(src).filter((f) => /\.tsx?$/.test(f) && !f.includes(`${join('src', 'i18n')}`))

test('t fills {slots} and leaves a missing slot visible', () => {
  assert.equal(t('update.availableBody', { version: '0.3.0' }), 'Version 0.3.0. Repodeck closes and opens again.')
  assert.equal(t('page.planned', {}), 'Planned: {when}')
})

test('a key missing in another language falls back to English', () => {
  registerLocale('fr', { 'nav.accounts': 'Comptes' })
  assert.equal(t('nav.accounts', {}, 'fr'), 'Comptes')
  assert.equal(t('nav.projects', {}, 'fr'), en['nav.projects'])
  registerLocale('fr', {})
})

test('setLocale changes the language and only known locales exist', () => {
  registerLocale('ar', { 'nav.about': 'حول' })
  setLocale('ar')
  assert.equal(getLocale(), 'ar')
  assert.equal(t('nav.about'), 'حول')
  setLocale('en')
  registerLocale('ar', {})
  assert.equal(t('nav.about'), 'About')
})

test('hasKey only accepts real keys (not inherited ones)', () => {
  assert.equal(hasKey('nav.about'), true)
  assert.equal(hasKey('toString'), false)
  assert.equal(hasKey('nope'), false)
})

test('every text has the same {slots} rules: names are letters only and no text is empty', () => {
  for (const [k, v] of Object.entries(en)) {
    assert.ok(v.trim().length > 0, `${k} is empty`)
    assert.ok(!/\{[^a-zA-Z}]|\{[a-zA-Z]*[^a-zA-Z}]/.test(v), `${k} has a bad slot`)
  }
})

test('every key used in the code exists in en.ts', () => {
  const used = new Set<string>()
  for (const f of code) {
    for (const m of readFileSync(f, 'utf8').matchAll(/\bt\(\s*'([^']+)'/g)) used.add(m[1]!)
  }
  assert.ok(used.size > 20, 'found the t() calls')
  for (const k of used) assert.ok(k in en, `missing key ${k}`)
})

test('every plural text has both a .one and a .other form', () => {
  const bases = new Set<string>()
  for (const f of code) for (const m of readFileSync(f, 'utf8').matchAll(/\btn\(\s*'([^']+)'/g)) bases.add(m[1]!)
  assert.ok(bases.size >= 2)
  for (const b of bases) assert.ok(`${b}.one` in en && `${b}.other` in en, b)
  for (const k of Object.keys(en)) if (k.endsWith('.one')) assert.ok(`${k.slice(0, -4)}.other` in en, k)
})

test('tn picks one or other and fills {n}', () => {
  assert.equal(tn('accounts.count', 1), '1 account')
  assert.equal(tn('accounts.count', 0), '0 accounts')
  assert.equal(tn('accounts.projects', 12), '12 projects')
})

test('keys named in nav.ts exist', async () => {
  const { NAV } = await import('../../src/nav')
  for (const n of NAV) for (const k of [n.label, n.blurb] as TextKey[]) assert.ok(k in en, k)
})

test('components have no hard-coded visible text', () => {
  const bad: string[] = []
  for (const f of code.filter((x) => x.includes(`${join('src', 'components')}`) || x.endsWith('App.tsx'))) {
    const s = readFileSync(f, 'utf8')
    // text between tags, e.g. >Save< (entities like &#8212; and {expressions} are fine)
    for (const m of s.matchAll(/(?<!=)>\s*([A-Za-z][^<>{}]*[A-Za-z.!?])\s*</g)) bad.push(`${f}: ${m[1]}`)
    // text in these attributes
    for (const m of s.matchAll(/\b(aria-label|title|placeholder|alt)="([^"]+)"/g)) bad.push(`${f}: ${m[1]}="${m[2]}"`)
  }
  assert.deepEqual(bad, [])
})
