import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EXT_TABS, PLANNED, buildInfoText, installName, tabCount } from '../../src/extensions'
import { hasKey } from '../../src/i18n'

test('eight planned extensions, each with its own texts', () => {
  assert.equal(PLANNED.length, 8)
  assert.equal(new Set(PLANNED.map((p) => p.id)).size, 8)
  for (const p of PLANNED) for (const k of [p.name, p.desc, p.need]) assert.ok(hasKey(k), k)
})

test('tab counts: Browse shows the planned ones, nothing is installed or waiting for an update', () => {
  assert.deepEqual(EXT_TABS, ['browse', 'installed', 'updates'])
  assert.equal(tabCount('browse'), 8)
  assert.equal(tabCount('installed'), 0)
  assert.equal(tabCount('updates'), 0)
})

test('install name: only setup and portable are known, everything else is a development build', () => {
  assert.equal(installName('setup'), 'setup')
  assert.equal(installName('portable'), 'portable')
  assert.equal(installName(undefined), 'dev')
  assert.equal(installName('x'), 'dev')
})

test('build info text has version, build, channel and install type and nothing else', () => {
  const s = buildInfoText({ version: '0.5.0', buildId: 'build 61 · abc1234', channel: 'stable', install: 'Setup (installed)' })
  assert.equal(s, 'Repodeck 0.5.0\nBuild: build 61 · abc1234\nChannel: stable\nInstall: Setup (installed)')
})
