import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MOON, SUN, parseSide, themeIcon, toggleSide } from '../../src/sidebar'
import { en } from '../../src/i18n/en'

test('only "closed" closes the menu; anything else is open', () => {
  assert.equal(parseSide('closed'), 'closed')
  for (const v of ['open', '', null, undefined, 'CLOSED', 3]) assert.equal(parseSide(v), 'open')
})

test('the menu toggles both ways', () => {
  assert.equal(toggleSide('open'), 'closed')
  assert.equal(toggleSide('closed'), 'open')
})

test('the theme button shows the theme you would switch to', () => {
  assert.equal(themeIcon('dark'), SUN)
  assert.equal(themeIcon('light'), MOON)
  assert.notEqual(SUN, MOON)
})

test('the new words exist', () => {
  for (const k of ['theme.toLight', 'theme.toDark', 'sidebar.open', 'sidebar.close'] as const) assert.ok(en[k].length > 3)
})
