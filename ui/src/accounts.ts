import type { Account, AppState } from './api/state'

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
