import { test } from 'node:test'
import assert from 'node:assert/strict'
import { discoverEngine, validConn, Engine, EngineError } from '../../src/api/engine'

const good = { baseUrl: 'http://127.0.0.1:4180', token: 'abcdef0123456789' }

test('validConn accepts only loopback addresses and plain tokens', () => {
  assert.equal(validConn(good), true)
  for (const bad of [
    null, 'x', {}, { baseUrl: 'http://127.0.0.1:4180' }, { token: 'abcdef0123456789' },
    { baseUrl: 'http://evil.example:4180', token: 'abcdef0123456789' },
    { baseUrl: 'https://127.0.0.1:4180', token: 'abcdef0123456789' },
    { baseUrl: 'http://127.0.0.1:4180/x', token: 'abcdef0123456789' },
    { baseUrl: 'http://127.0.0.1.evil.example:4180', token: 'abcdef0123456789' },
    { baseUrl: 'http://localhost:4180', token: 'abcdef0123456789' },
    { baseUrl: 'http://127.0.0.1:4180', token: 'short' },
    { baseUrl: 'http://127.0.0.1:4180', token: 'has space in it!' },
  ]) assert.equal(validConn(bad), false, JSON.stringify(bad))
})

test('discovers the engine through the desktop window', async () => {
  const d = await discoverEngine({ __TAURI__: { core: { invoke: async (cmd: string) => { assert.equal(cmd, 'engine_info'); return JSON.stringify(good) } } } })
  assert.deepEqual(d.conn, good)
})

test('a desktop window that cannot start the engine gives its reason', async () => {
  const d = await discoverEngine({ __TAURI__: { core: { invoke: async () => { throw 'cannot start the engine at C:\\x' } } } })
  assert.equal(d.conn, null)
  assert.match(d.reason, /cannot start the engine/)
})

test('a desktop window cannot point the UI at a foreign address', async () => {
  const d = await discoverEngine({ __TAURI__: { core: { invoke: async () => JSON.stringify({ baseUrl: 'http://evil.example:1', token: 'abcdef0123456789' }) } } })
  assert.equal(d.conn, null)
})

test('browser development uses ?engine=&token=', async () => {
  const d = await discoverEngine({ search: '?engine=http://127.0.0.1:4180&token=abcdef0123456789' })
  assert.deepEqual(d.conn, good)
  const bad = await discoverEngine({ search: '?engine=http://evil.example&token=abcdef0123456789' })
  assert.equal(bad.conn, null)
  const none = await discoverEngine({ search: '' })
  assert.equal(none.conn, null)
  assert.match(none.reason, /desktop window/)
})

test('call sends the token and the JSON body to /api/<name>', async () => {
  let seen: { url: string; init: RequestInit } | null = null
  const f = (async (url: string, init: RequestInit) => { seen = { url, init }; return new Response(JSON.stringify({ buildId: 'v1' })) }) as unknown as typeof fetch
  const out = await new Engine(good, f).call<{ buildId: string }>('state', { a: 1 })
  assert.equal(out.buildId, 'v1')
  assert.equal(seen!.url, 'http://127.0.0.1:4180/api/state')
  assert.equal(seen!.init.method, 'POST')
  assert.equal((seen!.init.headers as Record<string, string>)['X-Token'], good.token)
  assert.equal(seen!.init.body, '{"a":1}')
})

test('call turns engine errors into EngineError with the engine message', async () => {
  const f = (async () => new Response(JSON.stringify({ error: 'no such profile' }), { status: 400 })) as unknown as typeof fetch
  await assert.rejects(new Engine(good, f).call('status'), (e: unknown) => e instanceof EngineError && e.status === 400 && e.message === 'no such profile')
  const g = (async () => new Response('boom', { status: 403 })) as unknown as typeof fetch
  await assert.rejects(new Engine(good, g).call('state'), (e: unknown) => e instanceof EngineError && e.status === 403)
})

test('call refuses an action name that is not a plain word', async () => {
  const f = (async () => new Response('{}')) as unknown as typeof fetch
  for (const name of ['../x', 'a b', 'State', '', 'x?y=1']) await assert.rejects(new Engine(good, f).call(name))
})
