import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseBuildId, loadBuildId, FALLBACK } from '../../src/buildId'

test('parses a stable Build ID', () => {
  const i = parseBuildId('v0.2.0 · build 57 · a1b2c3d')
  assert.equal(i.version, '0.2.0')
  assert.equal(i.buildId, 'v0.2.0 · build 57 · a1b2c3d')
  assert.equal(i.staging, false)
})

test('detects a staging Build ID', () => {
  assert.equal(parseBuildId('v0.2.0 · build 58 · a1b2c3d · staging').staging, true)
})

test('a local build is not staging', () => {
  const i = parseBuildId('v0.2.0 · dev')
  assert.equal(i.staging, false)
  assert.equal(i.version, '0.2.0')
})

test('loadBuildId reads build.json', async () => {
  const f = (async () => new Response(JSON.stringify({ buildId: 'v1.0.0 · build 9 · abc1234' }))) as typeof fetch
  assert.equal(await loadBuildId(f), 'v1.0.0 · build 9 · abc1234')
})

test('loadBuildId falls back on errors and bad data', async () => {
  const notFound = (async () => new Response('x', { status: 404 })) as typeof fetch
  const broken = (async () => { throw new Error('offline') }) as typeof fetch
  const empty = (async () => new Response(JSON.stringify({ buildId: '' }))) as typeof fetch
  assert.equal(await loadBuildId(notFound), FALLBACK)
  assert.equal(await loadBuildId(broken), FALLBACK)
  assert.equal(await loadBuildId(empty), FALLBACK)
})
