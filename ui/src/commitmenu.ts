import { shortHash, type Commit, type WorkView } from './workspace'
import type { TextKey } from './i18n'

export type MenuId = 'create-branch' | 'checkout' | 'cherry-pick' | 'revert' | 'reset-keep' | 'reset-soft' | 'tag' | 'copy-hash' | 'copy-message' | 'open-github'
export type MenuItem = { id: MenuId; blocked: TextKey | ''; group: 'git' | 'copy' }

/** The right-click choices for one commit, and the reason when a choice is not possible right now. */
export function menuFor(c: Commit, view: WorkView, github: string): MenuItem[] {
  const busy: TextKey | '' = view.operation !== '' ? 'cmenu.block.operation' : ''
  const detached: TextKey | '' = view.branch === '' ? 'cmenu.block.detached' : ''
  const isHead = c.hash === view.head
  const merge = c.parents.length > 1
  return [
    { id: 'create-branch', blocked: busy, group: 'git' },
    { id: 'checkout', blocked: busy || (isHead ? 'cmenu.block.here' : ''), group: 'git' },
    { id: 'cherry-pick', blocked: busy || detached || (isHead ? 'cmenu.block.here' : merge ? 'cmenu.block.merge' : ''), group: 'git' },
    { id: 'revert', blocked: busy || detached || (merge ? 'cmenu.block.merge' : ''), group: 'git' },
    { id: 'reset-keep', blocked: busy || detached || (isHead ? 'cmenu.block.here' : ''), group: 'git' },
    { id: 'reset-soft', blocked: busy || detached || (isHead ? 'cmenu.block.here' : ''), group: 'git' },
    { id: 'tag', blocked: busy, group: 'git' },
    { id: 'copy-hash', blocked: '', group: 'copy' },
    { id: 'copy-message', blocked: '', group: 'copy' },
    { id: 'open-github', blocked: github === '' ? 'cmenu.block.github' : '', group: 'copy' },
  ]
}

/** Keeps a menu of the given size inside the window. */
export function clampPosition(x: number, y: number, w: number, h: number, vw: number, vh: number): { left: number; top: number } {
  const left = Math.max(4, Math.min(x, vw - w - 4))
  const top = Math.max(4, Math.min(y, vh - h - 4))
  return { left, top }
}

/** The next enabled item in a direction (wraps around). Returns -1 when nothing is enabled. */
export function nextIndex(items: { blocked: string }[], from: number, dir: 1 | -1): number {
  const n = items.length
  for (let k = 1; k <= n; k++) {
    const i = (((from + dir * k) % n) + n) % n
    if (items[i]!.blocked === '') return i
  }
  return -1
}

/** Names of tags follow the same rules as branch names; only the "exists" answer is different. */
export const tagTitle = (c: Commit): string => shortHash(c.hash)
