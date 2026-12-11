/** The drawer at the bottom of the workspace: Activity and Console share it as two tabs. */
export type DrawerTab = 'activity' | 'console'
export const DRAWER_TABS: readonly DrawerTab[] = ['activity', 'console']
export const MIN_HEIGHT = 150
export const DEFAULT_HEIGHT = 300
const KEY = 'repodeck-drawer-height'

/** Keeps the drawer between a usable size and most of the window, leaving room for the panels above. */
export const clampHeight = (h: number, windowHeight: number): number => {
  const max = Math.max(MIN_HEIGHT, Math.round(windowHeight * 0.7))
  if (!Number.isFinite(h)) return Math.min(DEFAULT_HEIGHT, max)
  return Math.min(max, Math.max(MIN_HEIGHT, Math.round(h)))
}

export function loadHeight(): number {
  try {
    const n = Number(localStorage.getItem(KEY))
    return Number.isFinite(n) && n > 0 ? n : DEFAULT_HEIGHT
  } catch {
    return DEFAULT_HEIGHT
  }
}
export function saveHeight(h: number): void {
  try { localStorage.setItem(KEY, String(Math.round(h))) } catch { /* it still applies for this session */ }
}

/** The button of a tab: opens it, switches to it, or closes the drawer when it is already the one shown. */
export const nextTab = (current: DrawerTab | null, pressed: DrawerTab): DrawerTab | null => (current === pressed ? null : pressed)

/** Web addresses inside a text (Git prints a help page and sometimes a one-time unblock page). */
export function linksIn(text: string): string[] {
  const found = text.match(/https:\/\/[^\s"'<>)\]]+/g) ?? []
  return [...new Set(found.map((l) => l.replace(/[.,;:]+$/, '')))].slice(0, 5)
}
