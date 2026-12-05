import type { TextKey } from './i18n'

export type PageId = 'dashboard' | 'projects' | 'workspace' | 'accounts' | 'settings' | 'extensions' | 'about'

/** `label` and `blurb` are text keys, not text. `sprint` is the sprint that builds the screen; null means after 1.0. */
export type NavItem = { id: PageId; label: TextKey; icon: string; blurb: TextKey; sprint: number | null }

export const NAV: NavItem[] = [
  { id: 'dashboard', label: 'nav.dashboard', icon: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z', blurb: 'nav.dashboard.blurb', sprint: 6 },
  { id: 'projects', label: 'nav.projects', icon: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', blurb: 'nav.projects.blurb', sprint: 4 },
  { id: 'workspace', label: 'nav.workspace', icon: 'M6 3v12M6 15a3 3 0 1 0 .01 0M18 6a3 3 0 1 0 .01 0M18 9c0 6-12 3-12 6', blurb: 'nav.workspace.blurb', sprint: 5 },
  { id: 'accounts', label: 'nav.accounts', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.6-7 8-7s8 3 8 7', blurb: 'nav.accounts.blurb', sprint: 4 },
  { id: 'settings', label: 'nav.settings', icon: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M6 14v6', blurb: 'nav.settings.blurb', sprint: 6 },
  { id: 'extensions', label: 'nav.extensions', icon: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5', blurb: 'nav.extensions.blurb', sprint: null },
  { id: 'about', label: 'nav.about', icon: 'M12 11v5M12 8v.01M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', blurb: 'nav.about.blurb', sprint: 3 },
]

export function pageFromHash(hash: string): PageId {
  const id = hash.replace(/^#\/?/, '').split('?')[0]!
  return NAV.some((n) => n.id === id) ? (id as PageId) : 'dashboard'
}
