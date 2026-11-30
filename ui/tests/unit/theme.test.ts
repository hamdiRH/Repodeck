import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseTheme } from '../../src/theme'

test('only "light" gives the light theme', () => {
  assert.equal(parseTheme('light'), 'light')
  for (const v of ['dark', '', null, undefined, 'LIGHT', 42]) assert.equal(parseTheme(v), 'dark')
})
