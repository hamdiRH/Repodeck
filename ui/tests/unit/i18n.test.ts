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

const slotsSubset = (a: string, b: string) => slotsOf(a).split(',').filter(Boolean).every((x) => slotsOf(b).split(',').includes(x))
const slotsOf = (s: string) => [...s.matchAll(/\{([a-zA-Z]+)\}/g)].map((m) => m[1]!).sort().join(',')

test('French has a text for every key, with the same {slots} as English', async () => {
  const { fr } = await import('../../src/i18n/fr')
  const missing = Object.keys(en).filter((k) => !(k in fr))
  assert.deepEqual(missing, [], `no French text for: ${missing.slice(0, 5).join(', ')}`)
  assert.deepEqual(Object.keys(fr).filter((k) => !(k in en)), [], 'French has a key that English does not')
  for (const [k, v] of Object.entries(fr)) {
    assert.ok(v.trim().length > 0, `${k} is empty in French`)
    assert.equal(slotsOf(v), slotsOf(en[k as TextKey]), `${k}: the {slots} differ from English`)
  }
})

test('French keeps the brand and the Git words, and does not leave English sentences behind', async () => {
  const { fr } = await import('../../src/i18n/fr')
  assert.equal(fr['app.name'], 'Repodeck')
  const same = Object.entries(fr).filter(([k, v]) => v === en[k as TextKey] && v.split(' ').length >= 4)
  assert.deepEqual(same.map(([k]) => k), [], 'these long texts are still English')
})

test('French says "one" for 0 and 1, English only for 1', async () => {
  const { fr } = await import('../../src/i18n/fr')
  const { localeOf, isOne } = await import('../../src/i18n')
  assert.equal(isOne(0, 'fr'), true)
  assert.equal(isOne(1, 'fr'), true)
  assert.equal(isOne(2, 'fr'), false)
  assert.equal(isOne(0, 'en'), false)
  assert.equal(isOne(1, 'en'), true)
  registerLocale('fr', fr)
  setLocale('fr')
  assert.equal(tn('accounts.count', 0), '0 compte')
  assert.equal(tn('accounts.count', 3), '3 comptes')
  setLocale('en')
  assert.equal(tn('accounts.count', 0), '0 accounts')
  assert.equal(localeOf('fr'), 'fr')
  assert.equal(localeOf('xx'), 'en')
  assert.equal(localeOf(undefined), 'en')
})

test('Arabic has a text for every key, with the same {slots} as English; .two forms are only for counts', async () => {
  const { ar } = await import('../../src/i18n/ar')
  const table = ar as Record<string, string>
  const missing = Object.keys(en).filter((k) => !(k in table))
  assert.deepEqual(missing, [], `no Arabic text for: ${missing.slice(0, 5).join(', ')}`)
  for (const [k, v] of Object.entries(table)) {
    assert.ok(v.trim().length > 0, `${k} is empty in Arabic`)
    if (k.endsWith('.two')) {
      assert.ok(`${k.slice(0, -4)}.one` in en, `${k} has no .one in English`)
      assert.ok(slotsSubset(v, en[`${k.slice(0, -4)}.one` as TextKey]), `${k}: the {slots} differ`)
      continue
    }
    assert.ok(k in en, `Arabic has a key English does not: ${k}`)
    // Arabic says "one project" without the number, so a .one text may leave {n} out.
    if (k.endsWith('.one')) assert.ok(slotsSubset(v, en[k as TextKey]), `${k}: the {slots} differ from English`)
    else assert.equal(slotsOf(v), slotsOf(en[k as TextKey]), `${k}: the {slots} differ from English`)
  }
  assert.equal(table['app.name'], 'Repodeck')
})

test('Arabic uses the dual form for exactly 2, and writes right to left', async () => {
  const { ar } = await import('../../src/i18n/ar')
  const { dirOf } = await import('../../src/i18n')
  registerLocale('ar', ar as Record<string, string>)
  setLocale('ar')
  assert.notEqual(tn('accounts.count', 2), tn('accounts.count', 3))
  assert.ok(tn('accounts.count', 2).length > 0)
  assert.equal(tn('accounts.count', 1), t('accounts.count.one', { n: 1 }))
  assert.ok(!tn('accounts.count', 2).includes('{'))
  setLocale('en')
  assert.equal(dirOf('ar'), 'rtl')
  assert.equal(dirOf('fr'), 'ltr')
  assert.equal(dirOf('en'), 'ltr')
})

test('the pull request chip text follows each language\'s plural rule', async () => {
  const { fr } = await import('../../src/i18n/fr')
  const { ar } = await import('../../src/i18n/ar')
  registerLocale('fr', fr)
  registerLocale('ar', ar as Record<string, string>)
  setLocale('en')
  assert.equal(tn('top.pulls', 1), '1 open pull request')
  assert.equal(tn('top.pulls', 4), '4 open pull requests')
  setLocale('fr')
  assert.equal(tn('top.pulls', 0), '0 pull request ouverte')
  assert.equal(tn('top.pulls', 2), '2 pull requests ouvertes')
  setLocale('ar')
  assert.equal(tn('top.pulls', 2), 'pull requests مفتوحان')
  assert.equal(tn('top.pulls', 5), '5 pull requests مفتوحة')
  setLocale('en')
})

test('no screen text promises a language that is already there ("coming")', () => {
  for (const [k, v] of Object.entries(en)) assert.ok(!/\bcoming\b/i.test(String(v)) || !k.startsWith('set.lang'), `${k} still says something is coming`)
})
