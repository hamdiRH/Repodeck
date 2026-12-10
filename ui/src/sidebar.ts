import type { Account } from './api/state'
/** The side menu can be closed to icons. The choice is remembered on this computer. */
export type SideState = 'open' | 'closed'

const KEY = 'repodeck-sidebar'

export const parseSide = (value: unknown): SideState => (value === 'closed' ? 'closed' : 'open')

export function loadSide(): SideState {
  try {
    return parseSide(localStorage.getItem(KEY))
  } catch {
    return 'open' // storage can be blocked
  }
}

export function saveSide(side: SideState): void {
  try {
    localStorage.setItem(KEY, side)
  } catch {
    /* it still applies for this session */
  }
}

export const toggleSide = (side: SideState): SideState => (side === 'open' ? 'closed' : 'open')

/** Icon paths (24x24, stroke) for the theme button: it shows the theme you would switch to. */
export const SUN = 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4'
export const MOON = 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z'
export const themeIcon = (theme: 'dark' | 'light'): string => (theme === 'light' ? MOON : SUN)

/** The account shown at the bottom of the side menu: the one of the open project, else the default account. */
export function activeAccount(s: { projects: { path: string; account: string }[]; accounts: Account[]; defaultAccount: string } | null, projectPath: string): Account | null {
  if (!s) return null
  const p = projectPath === '' ? undefined : s.projects.find((x) => x.path === projectPath)
  const id = (p && p.account) || s.defaultAccount
  return s.accounts.find((a) => a.id === id) ?? null
}
