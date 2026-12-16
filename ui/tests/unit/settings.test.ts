import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EDITORS, LANGS, RULES, editorLabel, needsEditorPath, TERMINALS, THEMES, needsCmderPath, projectsIn, updateLine, withFolder, withoutFolder } from '../../src/settings'
import { hasKey } from '../../src/i18n'
import { parseThemePref, resolveTheme } from '../../src/theme'
import { parseState } from '../../src/api/state'

test('theme choice: only light and system are kept, anything else is dark', () => {
  assert.equal(parseThemePref('light'), 'light')
  assert.equal(parseThemePref('system'), 'system')
  for (const v of ['dark', '', null, undefined, 'SYSTEM', 3]) assert.equal(parseThemePref(v), 'dark')
})

test('System follows Windows, the other two ignore it', () => {
  assert.equal(resolveTheme('system', true), 'dark')
  assert.equal(resolveTheme('system', false), 'light')
  assert.equal(resolveTheme('dark', false), 'dark')
  assert.equal(resolveTheme('light', true), 'light')
})

test('every label the page uses exists in English', () => {
  for (const x of [...THEMES, ...TERMINALS]) assert.ok(hasKey(x.label), x.label)
  for (const k of RULES) assert.ok(hasKey(k), k)
  assert.equal(RULES.length, 7)
})

test('English, French and Arabic can all be chosen', () => {
  assert.deepEqual(LANGS.filter((l) => l.ready).map((l) => l.id), ['en', 'fr', 'ar'])
  assert.deepEqual(LANGS.map((l) => l.id), ['en', 'fr', 'ar'])
})

test('terminal choices match the engine and only Cmder needs a folder', () => {
  assert.deepEqual(TERMINALS.map((x) => x.id), ['auto', 'wt', 'cmder', 'cmd'])
  assert.equal(needsCmderPath('cmder'), true)
  assert.equal(needsCmderPath('wt'), false)
})

test('projects are counted inside each scan folder, ignoring case and slash style', () => {
  const projects = [{ path: 'C:\\Code\\a' }, { path: 'c:/code/b/sub' }, { path: 'C:\\CodeX\\no' }, { path: 'D:\\Work\\c' }]
  assert.deepEqual(projectsIn(['C:\\Code', 'D:\\Work\\', 'E:\\none'], projects), { 'C:\\Code': 2, 'D:\\Work\\': 1, 'E:\\none': 0 })
})

test('adding a folder refuses empty and repeated ones, removing keeps the rest', () => {
  assert.equal(withFolder(['C:\\Code'], '  '), null)
  assert.equal(withFolder(['C:\\Code'], 'c:\\code\\'), null)
  assert.deepEqual(withFolder(['C:\\Code'], '"D:\\Work"'), ['C:\\Code', 'D:\\Work'])
  assert.deepEqual(withoutFolder(['a', 'b', 'c'], 'b'), ['a', 'c'])
})

test('the Updates card says what happened, and only offers the install when there is one', () => {
  assert.equal(updateLine({ step: 'idle' }).canApply, false)
  assert.equal(updateLine({ step: 'checking' }).key, 'set.upd.checking')
  assert.equal(updateLine({ step: 'current', version: '1' }).tone, 'ok')
  assert.deepEqual(updateLine({ step: 'off', reason: 'Not switched on' }).params, { reason: 'Not switched on' })
  const a = updateLine({ step: 'available', info: { enabled: true, current: '0.5.0', latest: '0.6.0', available: true } })
  assert.equal(a.canApply, true)
  assert.deepEqual(a.params, { version: '0.6.0' })
  assert.equal(updateLine({ step: 'error', message: 'x' }).canApply, false)
  assert.equal(updateLine({ step: 'error', message: 'x', info: { enabled: true, current: '1' } }).canApply, true)
})

test('the state carries the terminal choice', () => {
  const s = parseState({ terminal: 'cmder', cmderPath: 'C:\\Tools\\cmder' })
  assert.equal(s.terminal, 'cmder')
  assert.equal(s.cmderPath, 'C:\\Tools\\cmder')
  assert.equal(parseState({}).terminal, '')
})

test('editors: three choices, every label has a text, the path box is only for another program', () => {
  assert.deepEqual(EDITORS.map((e) => e.id), ['code', 'cursor', 'custom'])
  for (const e of EDITORS) assert.ok(hasKey(e.label), e.label)
  assert.equal(needsEditorPath('custom'), true)
  assert.equal(needsEditorPath('code'), false)
  assert.equal(editorLabel('code'), 'set.editor.code')
  assert.equal(editorLabel('cursor'), 'set.editor.cursor')
  assert.equal(editorLabel('custom'), 'projp.editor')
  assert.ok(hasKey(editorLabel('custom')))
})

test('the editor and the automatic update check come from the engine, with safe defaults', () => {
  const a = parseState({})
  assert.deepEqual([a.editor, a.editorPath, a.updateAuto], ['code', '', true])
  const b = parseState({ editor: 'custom', editorPath: 'C:\\e.exe', updateAuto: false })
  assert.deepEqual([b.editor, b.editorPath, b.updateAuto], ['custom', 'C:\\e.exe', false])
  assert.equal(parseState({ editor: 'vim' }).editor, 'code')
})
