import type { Account, AppState } from './api/state'
import type { Health } from './health'

export type AccountView = {
  id: string
  label: string
  username: string
  initial: string
  /** A safe CSS colour, or '' to use the app colour. */
  color: string
  isDefault: boolean
  hasSsh: boolean
  projects: number
  name: string
  email: string
}

const HEX = /^#[0-9a-fA-F]{6}$/

/** What one row of the Accounts list shows. Colours come from the engine, so only a plain #rrggbb is trusted. */
export function accountView(a: Account, s: AppState): AccountView {
  const text = (a.label || a.username || '?').trim()
  return {
    id: a.id,
    label: a.label || a.username,
    username: a.username,
    initial: (Array.from(text)[0] ?? '?').toUpperCase(),
    color: HEX.test(a.color) ? a.color : '',
    isDefault: s.defaultAccount !== '' && s.defaultAccount === a.id,
    hasSsh: a.sshKey !== '',
    projects: s.projects.filter((p) => p.account === a.id).length,
    name: a.name,
    email: a.email,
  }
}

/** The default account is listed first; the others keep the engine's order. */
export function accountViews(s: AppState): AccountView[] {
  const all = s.accounts.map((a) => accountView(a, s))
  return [...all.filter((v) => v.isDefault), ...all.filter((v) => !v.isDefault)]
}

/** ok: works. off: not set up. bad: set up but broken. wait: not known yet (checking, or GitHub not reached). */
export type Mark = 'ok' | 'off' | 'bad' | 'wait'
export type Methods = { https: Mark; gh: Mark; ssh: Mark }

/** The three sign-in methods of an account, from its last health check (null while it is not known). */
export function methodMarks(h: Health | null, hasSsh: boolean): Methods {
  if (!h) return { https: 'wait', gh: 'wait', ssh: hasSsh ? 'ok' : 'off' }
  const https: Mark = !h.gcm ? 'off' : h.login === 'ok' ? 'ok' : h.login === 'offline' ? 'wait' : 'bad'
  const ssh: Mark = !hasSsh ? 'off' : h.ssh === 'failed' ? 'bad' : 'ok'
  return { https, gh: h.gh ? 'ok' : 'off', ssh }
}

/** Needs attention: the check found a bad or missing login or a broken key. Accounts not checked yet count as active. */
export function isInactive(h: Health | null): boolean {
  return !!h && (h.level === 'bad' || h.level === 'warn')
}

export type AccountFilter = 'all' | 'active' | 'inactive'

export type AccountStats = { accounts: number; connected: number; checked: number; ssh: number; withoutSsh: number; projects: number; attention: number }

/** The four numbers above the list. `connected` counts only accounts that were checked and are fine. */
export function accountStats(views: AccountView[], health: Record<string, Health | null>, totalProjects: number): AccountStats {
  const checked = views.filter((v) => !!health[v.id]).length
  const connected = views.filter((v) => { const h = health[v.id]; return !!h && h.level === 'ok' }).length
  const ssh = views.filter((v) => v.hasSsh).length
  return { accounts: views.length, connected, checked, ssh, withoutSsh: views.length - ssh, projects: totalProjects, attention: views.filter((v) => isInactive(health[v.id] ?? null)).length }
}
