import type { Account } from './api/state'
import type { TextKey } from './i18n'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>

/** Which logins Windows and the GitHub CLI have saved. Never contains a token (the engine does not send one). */
export type Connections = { gcmAvailable: boolean; gcm: string[]; ghInstalled: boolean; gh: string[] }

export function parseConnections(raw: unknown): Connections {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const gh = r.gh && typeof r.gh === 'object' && !Array.isArray(r.gh) ? Object.entries(r.gh as Record<string, unknown>).filter(([, v]) => v === true).map(([k]) => k.toLowerCase()) : []
  const gcm = Array.isArray(r.gcm) ? r.gcm.filter((x): x is string => typeof x === 'string').map((x) => x.toLowerCase()) : []
  return { gcmAvailable: r.gcmAvailable === true, gcm, ghInstalled: r.ghInstalled === true, gh }
}

/** ok: GitHub accepted the saved login. gh: only the GitHub CLI has a login. none: this account signs in with SSH only. */
export type Login = 'ok' | 'expired' | 'missing' | 'offline' | 'failed' | 'gh' | 'none'
export type Ssh = 'ok' | 'failed' | 'none' | 'untested'
export type Level = 'ok' | 'warn' | 'bad' | 'unknown'
/** `gcm` and `gh` tell which saved logins this account has (Windows Credential Manager, GitHub CLI). */
export type Health = { login: Login; ssh: Ssh; level: Level; detail: string; gcm: boolean; gh: boolean }

/** Reads the engine's error text for `verify`. The texts are pinned by a Go test (engine/health_test.go). */
export function classifyVerifyError(message: string): Login {
  const m = message.toLowerCase()
  if (m.includes('expired')) return 'expired'
  if (m.includes('no saved login')) return 'missing'
  if (m.includes('could not reach')) return 'offline'
  return 'failed'
}

export function levelOf(login: Login, ssh: Ssh): Level {
  if (login === 'expired' || login === 'failed' || ssh === 'failed') return 'bad'
  if (login === 'missing') return 'warn'
  if (login === 'offline') return 'unknown'
  return 'ok'
}

const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/**
 * Checks one account. The login is always checked (fast). The SSH key is tested only when `ssh` is true,
 * because that connects to GitHub and can take several seconds.
 */
export async function checkAccount(ask: Ask, conn: Connections, a: Account, opts: { ssh: boolean }): Promise<Health> {
  const user = a.username.toLowerCase()
  let login: Login
  let detail = ''
  if (conn.gcm.includes(user)) {
    try {
      await ask('verify', { id: a.id })
      login = 'ok'
    } catch (e) {
      detail = msg(e)
      login = classifyVerifyError(detail)
    }
  } else if (conn.gh.includes(user)) {
    login = 'gh'
  } else {
    login = a.sshKey !== '' ? 'none' : 'missing'
  }
  let ssh: Ssh = a.sshKey === '' ? 'none' : 'untested'
  if (a.sshKey !== '' && opts.ssh) {
    try {
      await ask('test-ssh', { id: a.id })
      ssh = 'ok'
    } catch (e) {
      ssh = 'failed'
      detail = detail || msg(e)
    }
  }
  return { login, ssh, level: levelOf(login, ssh), detail, gcm: conn.gcm.includes(user), gh: conn.gh.includes(user) }
}

export const LOGIN_TEXT: Record<Login, TextKey> = {
  ok: 'health.login.ok',
  expired: 'health.login.expired',
  missing: 'health.login.missing',
  offline: 'health.login.offline',
  failed: 'health.login.failed',
  gh: 'health.login.gh',
  none: 'health.login.none',
}
export const SSH_TEXT: Record<Ssh, TextKey | null> = { ok: 'health.ssh.ok', failed: 'health.ssh.failed', untested: 'health.ssh.untested', none: null }
