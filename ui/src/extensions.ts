import type { TextKey } from './i18n'

/** The eight planned extensions of board "Extensions". Nothing installs yet: the page only shows what they will look like. */
export type Planned = { id: string; name: TextKey; desc: TextKey; need: TextKey; color: string; icon: string }

export const PLANNED: Planned[] = [
  { id: 'prs', name: 'ext.prs.n', desc: 'ext.prs.d', need: 'ext.need.signin', color: '#6D4AFF', icon: 'M6 3v12M6 15a3 3 0 1 0 .01 0M18 6a3 3 0 1 0 .01 0M18 9c0 6-12 3-12 6' },
  { id: 'issues', name: 'ext.issues.n', desc: 'ext.issues.d', need: 'ext.need.signin', color: '#2D6BE0', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 8v5M12 16v.01' },
  { id: 'blame', name: 'ext.blame.n', desc: 'ext.blame.d', need: 'ext.need.none', color: '#0E8F8F', icon: 'M4 6h16M4 12h10M4 18h13' },
  { id: 'sbs', name: 'ext.sbs.n', desc: 'ext.sbs.d', need: 'ext.need.none', color: '#B23A6E', icon: 'M4 5h7v14H4zM13 5h7v14h-7z' },
  { id: 'image', name: 'ext.image.n', desc: 'ext.image.d', need: 'ext.need.none', color: '#9A5B00', icon: 'M4 5h16v14H4zM4 15l5-5 4 4 3-3 4 4' },
  { id: 'sign', name: 'ext.sign.n', desc: 'ext.sign.d', need: 'ext.need.key', color: '#2D6BE0', icon: 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z' },
  { id: 'notes', name: 'ext.notes.n', desc: 'ext.notes.d', need: 'ext.need.signin', color: '#6D4AFF', icon: 'M6 3h9l4 4v14H6zM9 12h7M9 16h7' },
  { id: 'health', name: 'ext.health.n', desc: 'ext.health.d', need: 'ext.need.none', color: '#0E8F8F', icon: 'M12 21s-8-4.5-8-11V5l8-2 8 2v5c0 6.5-8 11-8 11zM9 11l2 2 4-4' },
]

export type ExtTab = 'browse' | 'installed' | 'updates'
export const EXT_TABS: ExtTab[] = ['browse', 'installed', 'updates']

/** Counts shown in the tab labels. Nothing is installed, so Installed and Updates are 0. */
export const tabCount = (tab: ExtTab): number => (tab === 'browse' ? PLANNED.length : 0)

/** The text for build info that the person can paste into a bug report. No paths, no tokens. */
export function buildInfoText(o: { version: string; buildId: string; channel: string; install: string }): string {
  return [`Repodeck ${o.version}`, `Build: ${o.buildId}`, `Channel: ${o.channel}`, `Install: ${o.install}`].join('\n')
}

export type InstallName = 'setup' | 'portable' | 'dev'
export const installName = (kind: string | undefined): InstallName => (kind === 'setup' || kind === 'portable' ? kind : 'dev')
