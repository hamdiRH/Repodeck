import type { Change } from './workspace'

/** The two lists of the changes panel (like GitKraken). A file changed in both ways is in both. */
export type Side = 'staged' | 'unstaged'
export const stagedOf = (list: Change[]): Change[] => list.filter((c) => c.staged)
export const unstagedOf = (list: Change[]): Change[] => list.filter((c) => c.unstaged)
export const paths = (list: Change[]): string[] => list.map((c) => c.path)

/** The letter shown for a file in one list: its staged change in Staged, its unstaged change in Unstaged. */
export const codeIn = (c: Change, side: Side): string => (side === 'staged' ? c.x : c.y) || c.code

export type Row = { kind: 'file'; change: Change } | { kind: 'group'; dir: string; files: Change[] }
export const GROUP_AT = 8

/**
 * Many new files in one folder (a database folder, node_modules, build output) would bury everything else.
 * Untracked files that share their first folder become one row once there are GROUP_AT or more of them.
 * The order follows the first file of each folder.
 */
export function rowsOf(list: Change[], groupAt = GROUP_AT): Row[] {
  const top = (c: Change): string => (c.y === '?' && c.path.includes('/') ? c.path.slice(0, c.path.indexOf('/')) : '')
  const count = new Map<string, number>()
  for (const c of list) { const d = top(c); if (d !== '') count.set(d, (count.get(d) ?? 0) + 1) }
  const out: Row[] = []
  const seen = new Map<string, Extract<Row, { kind: 'group' }>>()
  for (const c of list) {
    const d = top(c)
    if (d !== '' && (count.get(d) ?? 0) >= groupAt) {
      const have = seen.get(d)
      if (have) have.files.push(c)
      else { const g = { kind: 'group' as const, dir: d, files: [c] }; seen.set(d, g); out.push(g) }
    } else out.push({ kind: 'file', change: c })
  }
  return out
}

/** Folders of new files that are big enough to be worth a line in .gitignore. */
export const ignoreHint = (rows: Row[]): string[] => rows.flatMap((r) => (r.kind === 'group' ? [r.dir] : []))
