export type PageId = 'dashboard' | 'projects' | 'workspace' | 'accounts' | 'settings' | 'extensions' | 'about'

export type NavItem = { id: PageId; label: string; icon: string; blurb: string; sprint: string }

export const NAV: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z', blurb: 'Activity, projects that need you, and system health.', sprint: 'Sprint 6' },
  { id: 'projects', label: 'Projects', icon: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', blurb: 'Every Git project on this PC, with its account and status.', sprint: 'Sprint 4' },
  { id: 'workspace', label: 'Git workspace', icon: 'M6 3v12M6 15a3 3 0 1 0 .01 0M18 6a3 3 0 1 0 .01 0M18 9c0 6-12 3-12 6', blurb: 'Graph, commit, branches, push, pull and undo.', sprint: 'Sprint 5' },
  { id: 'accounts', label: 'Accounts', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.6-7 8-7s8 3 8 7', blurb: 'Your GitHub accounts, sign-in methods and commit identity.', sprint: 'Sprint 4' },
  { id: 'settings', label: 'Settings', icon: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M6 14v6', blurb: 'Language, theme, updates, tray and start with Windows.', sprint: 'Sprint 6' },
  { id: 'extensions', label: 'Extensions', icon: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5', blurb: 'Add features to Repodeck. Arrives after 1.0.', sprint: 'After 1.0' },
  { id: 'about', label: 'About', icon: 'M12 11v5M12 8v.01M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', blurb: 'Version, Build ID and updates.', sprint: 'Sprint 3' },
]

export function pageFromHash(hash: string): PageId {
  const id = hash.replace(/^#\/?/, '')
  return NAV.some((n) => n.id === id) ? (id as PageId) : 'dashboard'
}
