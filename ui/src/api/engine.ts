/** Typed client for the Go engine (the local API). The engine address and token never leave this computer. */

import { t } from '../i18n'

export type InstallKind = 'setup' | 'portable'
/** `kind` is only there inside the desktop window: it says which update file this install needs. */
export type EngineConn = { baseUrl: string; token: string; kind?: InstallKind }

export type EngineState = {
  version: string
  buildId: string
  channel: 'dev' | 'staging' | 'stable' | string
  [key: string]: unknown
}

export type Health = { ok: boolean; version: string; buildId: string; channel: string }

type Invoke = (cmd: string) => Promise<unknown>
export type DiscoverEnv = {
  __TAURI__?: { core?: { invoke?: Invoke } }
  search?: string
}

const LOOPBACK = /^http:\/\/127\.0\.0\.1:\d{2,5}$/
const TOKEN = /^[0-9a-zA-Z_-]{8,128}$/

export function validConn(c: unknown): c is EngineConn {
  if (!c || typeof c !== 'object') return false
  const { baseUrl, token, kind } = c as Record<string, unknown>
  const kindOk = kind === undefined || kind === 'setup' || kind === 'portable'
  return typeof baseUrl === 'string' && LOOPBACK.test(baseUrl) && typeof token === 'string' && TOKEN.test(token) && kindOk
}

export type Discovery = { conn: EngineConn | null; reason: string }

/** Finds the engine: first through the desktop window, then (for browser development and tests) `?engine=...&token=...`. */
export async function discoverEngine(env: DiscoverEnv = { __TAURI__: (window as unknown as DiscoverEnv).__TAURI__, search: window.location.search }): Promise<Discovery> {
  const invoke = env.__TAURI__?.core?.invoke
  if (typeof invoke === 'function') {
    try {
      const raw = await invoke('engine_info')
      const conn = typeof raw === 'string' ? JSON.parse(raw) : raw
      return validConn(conn) ? { conn, reason: '' } : { conn: null, reason: 'The engine gave an address that is not allowed.' }
    } catch (e) {
      return { conn: null, reason: typeof e === 'string' ? e : e instanceof Error ? e.message : 'The engine did not start.' }
    }
  }
  const q = new URLSearchParams(env.search ?? '')
  const conn = { baseUrl: q.get('engine') ?? '', token: q.get('token') ?? '' }
  if (q.has('engine') || q.has('token')) {
    return validConn(conn) ? { conn, reason: '' } : { conn: null, reason: 'The engine address in the page is not allowed.' }
  }
  return { conn: null, reason: 'Not running inside the desktop window.' }
}

export class EngineError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

export class Engine {
  constructor(readonly conn: EngineConn, private readonly fetcher: typeof fetch = (...a) => fetch(...a)) {}

  /** POST /api/<name> with the token, the way the engine expects. */
  async call<T = Record<string, unknown>>(name: string, body: Record<string, unknown> = {}, signal?: AbortSignal): Promise<T> {
    if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error(`bad action name: ${name}`)
    const res = await this.fetcher(`${this.conn.baseUrl}/api/${name}`, {
      method: 'POST',
      headers: { 'X-Token': this.conn.token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      ...(signal ? { signal } : {}),
    })
    const data = (await res.json().catch(() => ({}))) as { error?: string }
    if (!res.ok) throw new EngineError(data.error ?? t('error.engineStatus', { status: res.status }), res.status)
    return data as T
  }

  /** Address of the account picture. The engine fetches it from GitHub and keeps a copy; only the engine talks to GitHub. */
  avatarUrl(username: string): string {
    return `${this.conn.baseUrl}/avatar?t=${encodeURIComponent(this.conn.token)}&u=${encodeURIComponent(username)}`
  }

  async health(): Promise<Health> {
    const res = await this.fetcher(`${this.conn.baseUrl}/api/v1/health`)
    if (!res.ok) throw new EngineError(`Health check failed (${res.status}).`, res.status)
    return (await res.json()) as Health
  }

  state(): Promise<EngineState> {
    return this.call<EngineState>('state')
  }
}
