import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hasKey } from '../../src/i18n'
import { NAV, pageFromHash } from '../../src/nav'

test('hash maps to a page, unknown goes to dashboard', () => {
  assert.equal(pageFromHash('#/accounts'), 'accounts')
  assert.equal(pageFromHash('#about'), 'about')
  assert.equal(pageFromHash(''), 'dashboard')
  assert.equal(pageFromHash('#/nope'), 'dashboard')
})

test('every page has a label, an icon and a planned sprint', () => {
  assert.equal(NAV.length, 7)
  for (const n of NAV) {
    assert.ok(n.label && n.icon && n.blurb && n.sprint !== undefined, n.id)
    assert.ok(hasKey(n.label) && hasKey(n.blurb), n.id)
  }
  assert.equal(new Set(NAV.map((n) => n.id)).size, NAV.length)
})
