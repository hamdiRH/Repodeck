import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getAppWindow, inDesktopWindow } from '../../src/windowApi'

const fake = { minimize: async () => {}, toggleMaximize: async () => {}, close: async () => {}, startDragging: async () => {} }

test('no desktop window in a normal browser', () => {
  assert.equal(getAppWindow({}), null)
  assert.equal(inDesktopWindow({}), false)
  assert.equal(getAppWindow({ __TAURI__: {} }), null)
  assert.equal(getAppWindow({ __TAURI__: { window: {} } }), null)
})

test('finds the current window when Tauri provides it', () => {
  const w = getAppWindow({ __TAURI__: { window: { getCurrentWindow: () => fake } } })
  assert.equal(w, fake)
  assert.equal(inDesktopWindow({ __TAURI__: { window: { getCurrentWindow: () => fake } } }), true)
})

test('a throwing getCurrentWindow is treated as no window', () => {
  assert.equal(getAppWindow({ __TAURI__: { window: { getCurrentWindow: () => { throw new Error('x') } } } }), null)
})
