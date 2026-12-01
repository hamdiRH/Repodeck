import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Engine, validConn } from '../../src/api/engine'
import { applyUpdate, checkForUpdate, getInvoke, stateFromCheck, type UpdateInfo, type UpdateState } from '../../src/api/update'

const conn = { baseUrl: 'http://127.0.0.1:4180', token: 'abcdef0123456789', kind: 'setup' as const }
const info: UpdateInfo = { enabled: true, available: true, current: '0.2.0', latest: '0.3.0', asset: { name: 'x.exe', size: 5 } }

function fakeEngine(answers: Record<string, { status?: number; body: unknown }>, calls: { name: string; body: unknown }[] = []) {
  const fetcher = (async (url: string, init?: RequestInit) => {
    const name = url.split('/api/')[1]!
    calls.push({ name, body: JSON.parse(String(init?.body ?? '{}')) })
    const a = answers[name] ?? { status: 404, body: { error: 'nope' } }
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200 })
  }) as unknown as typeof fetch
  return new Engine(conn, fetcher)
}

test('the install kind is accepted only when it is setup or portable', () => {
  assert.equal(validConn(conn), true)
  assert.equal(validConn({ ...conn, kind: 'portable' }), true)
  assert.equal(validConn({ baseUrl: conn.baseUrl, token: conn.token }), true)
  assert.equal(validConn({ ...conn, kind: 'msi' }), false)
  assert.equal(validConn({ ...conn, kind: 5 }), false)
})

test('stateFromCheck: newer version, current, off, and a failed check', () => {
  assert.equal(stateFromCheck(info).step, 'available')
  assert.deepEqual(stateFromCheck({ enabled: true, available: false, current: '0.3.0', latest: '0.3.0' }), { step: 'current', version: '0.3.0' })
  assert.deepEqual(stateFromCheck({ enabled: false, reason: 'Updates are not switched on in this build yet.', current: '0.2.0' }), { step: 'off', reason: 'Updates are not switched on in this build yet.' })
  assert.equal(stateFromCheck({ enabled: true, failed: true, reason: 'cannot reach', current: '0.2.0' }).step, 'current', 'being offline is quiet')
})

test('checkForUpdate asks the engine with the install kind, and a broken engine is quiet', async () => {
  const calls: { name: string; body: unknown }[] = []
  const ok = fakeEngine({ 'update-check': { body: info } }, calls)
  assert.equal((await checkForUpdate(ok, 'portable')).step, 'available')
  assert.deepEqual(calls, [{ name: 'update-check', body: { kind: 'portable' } }])
  assert.equal((await checkForUpdate(fakeEngine({}), 'setup')).step, 'current')
})

test('applyUpdate downloads first, then asks the window to install exactly that file', async () => {
  const order: string[] = []
  const calls: { name: string; body: unknown }[] = []
  const engine = fakeEngine({ 'update-download': { body: { path: 'C:\\data\\updates\\Repodeck-Setup-v0.3.0-build60-abcdef1.exe' } } }, calls)
  const states: UpdateState[] = []
  await applyUpdate(engine, 'setup', async (cmd, args) => { order.push(`invoke ${cmd} ${JSON.stringify(args)}`) }, info, (s) => { states.push(s); order.push(s.step === 'working' ? s.phase : s.step) })
  assert.deepEqual(calls, [{ name: 'update-download', body: { kind: 'setup' } }], 'the window never sends an address, only the kind')
  assert.deepEqual(order, ['downloading', 'installing', 'invoke install_update {"path":"C:\\\\data\\\\updates\\\\Repodeck-Setup-v0.3.0-build60-abcdef1.exe"}'])
})

test('a failed download shows the engine message and does not install', async () => {
  let installed = false
  const states: UpdateState[] = []
  await applyUpdate(fakeEngine({ 'update-download': { status: 400, body: { error: 'the downloaded file does not match its signed checksum and was deleted' } } }), 'setup', async () => { installed = true }, info, (s) => states.push(s))
  assert.equal(installed, false)
  const last = states.at(-1)!
  assert.equal(last.step, 'error')
  assert.match((last as { message: string }).message, /signed checksum/)
})

test('a window that refuses to install shows its reason', async () => {
  const states: UpdateState[] = []
  const engine = fakeEngine({ 'update-download': { body: { path: 'C:\\x\\updates\\f.exe' } } })
  await applyUpdate(engine, 'setup', async () => { throw 'the update file is not in the updates folder' }, info, (s) => states.push(s))
  assert.deepEqual(states.at(-1), { step: 'error', message: 'the update file is not in the updates folder', info })
})

test('without the desktop window nothing is downloaded', async () => {
  const calls: { name: string; body: unknown }[] = []
  const states: UpdateState[] = []
  await applyUpdate(fakeEngine({}, calls), 'setup', null, info, (s) => states.push(s))
  assert.equal(calls.length, 0)
  assert.equal(states.at(-1)?.step, 'error')
})

test('getInvoke finds the desktop window function and nothing else', () => {
  assert.equal(getInvoke({}), null)
  assert.equal(getInvoke({ __TAURI__: {} }), null)
  const f = async () => undefined
  assert.equal(getInvoke({ __TAURI__: { core: { invoke: f } } }), f)
})
