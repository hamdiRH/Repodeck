/** Drawing the commit graph. The engine decides the lanes; this only turns them into shapes. */
import { refChips, type RefChip } from './workspace'

export const ROW = 44
export const LANE_COLORS = ['#8B6CFF', '#22D3EE', '#34D399', '#F5B942', '#FF6B86', '#6BA7FF']
const PAD = 14
export const GAP = 28

/** Distance between lanes. It never shrinks: with many branches the graph column gets wider (or is cut off and can be widened), the dots stay the same size, like GitKraken. */
export function laneGap(lanes: number): number {
  return lanes <= 1 ? 0 : GAP
}
export const graphWidth = (lanes: number): number => Math.round(2 * PAD + laneGap(lanes) * Math.max(0, lanes - 1))
export const laneX = (col: number, lanes: number): number => PAD + laneGap(lanes) * col
export const colorOf = (i: number): string => LANE_COLORS[((i % LANE_COLORS.length) + LANE_COLORS.length) % LANE_COLORS.length]!

export type Segment = { d: string; color: string }
/**
 * One row is ROW px tall. A line is [from column, to column, half, colour]: half 0 runs from the top edge to the dot,
 * half 1 from the dot to the bottom edge. Straight when the column does not change, a smooth bend when it does.
 */
export function rowSegments(lines: number[][], lanes: number): Segment[] {
  const mid = ROW / 2
  const out: Segment[] = []
  for (const l of lines) {
    const [from, to, half, color] = l
    if (from === undefined || to === undefined || half === undefined || color === undefined) continue
    const x1 = laneX(from, lanes), x2 = laneX(to, lanes)
    const [y1, y2] = half === 0 ? [0, mid] : [mid, ROW]
    const d = x1 === x2 ? `M${x1} ${y1}V${y2}` : `M${x1} ${y1}C${x1} ${(y1 + y2) / 2} ${x2} ${(y1 + y2) / 2} ${x2} ${y2}`
    out.push({ d, color: colorOf(color) })
  }
  return out
}

/** Which rows to build for the part of a long list that is on screen. */
export function visibleRange(scrollTop: number, viewport: number, count: number, rowH = ROW, overscan = 8): { start: number; end: number } {
  const top = Math.max(0, scrollTop)
  const start = Math.max(0, Math.floor(top / rowH) - overscan)
  const end = Math.min(count, Math.ceil((top + Math.max(viewport, rowH)) / rowH) + overscan)
  return { start: Math.min(start, count), end: Math.max(end, Math.min(start, count)) }
}

/** The scroll position that brings row `i` fully into view with the least movement. */
export function scrollToRow(i: number, scrollTop: number, viewport: number, rowH = ROW): number {
  const top = i * rowH
  if (top < scrollTop) return top
  if (top + rowH > scrollTop + viewport) return top + rowH - viewport
  return scrollTop
}

export type DiffLine = { kind: 'add' | 'del' | 'hunk' | 'meta' | 'ctx'; text: string }
/** Colour classes for a unified diff. Long output is cut so the screen stays fast. */
export function classifyDiff(text: string, limit = 2000): { lines: DiffLine[]; cut: boolean } {
  const all = text.split('\n')
  if (all.length > 0 && all[all.length - 1] === '') all.pop()
  const lines = all.slice(0, limit).map((raw): DiffLine => {
    if (raw.startsWith('@@')) return { kind: 'hunk', text: raw }
    if (/^(diff --git|index |--- |\+\+\+ |new file|deleted file|similarity|rename |old mode|new mode|Binary files)/.test(raw)) return { kind: 'meta', text: raw }
    if (raw.startsWith('+')) return { kind: 'add', text: raw }
    if (raw.startsWith('-')) return { kind: 'del', text: raw }
    return { kind: 'ctx', text: raw }
  })
  return { lines, cut: all.length > limit }
}

/** The dot of a commit has one size, whatever the number of lanes. */
export const NODE_RADIUS = 13
export const nodeRadius = (_lanes: number): number => NODE_RADIUS

/**
 * The dotted line of the working changes: from the "WIP" row down to the commit you are on.
 * `row` is the position in the list (0 is the WIP row), `headRow` the row of the current commit (-1 when it is not loaded).
 * Returns the vertical piece to draw in that row, or null.
 */
export function wipPiece(row: number, headRow: number): { y1: number; y2: number } | null {
  const mid = ROW / 2
  if (row === 0) return { y1: mid, y2: ROW }
  if (headRow < 0 || row > headRow) return null
  return row === headRow ? { y1: 0, y2: mid } : { y1: 0, y2: ROW }
}

/**
 * One label per branch (board: Workspace v2). A branch that is on this computer and on GitHub is ONE label, so
 * "staging" and "origin/staging" are not shown twice. The icons say where it lives; the tick says it is checked out.
 */
export type GraphLabel = { name: string; kind: 'branch' | 'tag'; current: boolean; local: boolean; remote: boolean }
export function graphLabels(refs: string[]): GraphLabel[] {
  const out: GraphLabel[] = []
  const chips = refChips(refs)
  const locals = new Set(chips.filter((c) => c.kind === 'head' || c.kind === 'branch').map((c) => c.label))
  for (const c of chips) {
    if (c.kind === 'tag') out.push({ name: c.label, kind: 'tag', current: false, local: false, remote: false })
    else if (c.kind === 'head' && c.label === 'HEAD') out.push({ name: 'HEAD', kind: 'branch', current: true, local: true, remote: false })
    else if (c.kind === 'head' || c.kind === 'branch') out.push({ name: c.label, kind: 'branch', current: c.kind === 'head', local: true, remote: remoteHas(chips, c.label) })
    else {
      const name = c.label.replace(/^origin\//, '')
      if (c.label.startsWith('origin/') && locals.has(name)) continue // merged into its local label
      out.push({ name: c.label.startsWith('origin/') ? name : c.label, kind: 'branch', current: false, local: false, remote: true })
    }
  }
  return out
}
const remoteHas = (chips: RefChip[], name: string): boolean => chips.some((c) => c.kind === 'remote' && c.label === `origin/${name}`)

/** The GitHub login hidden in a noreply address: "123+name@users.noreply.github.com" or "name@users.noreply.github.com". */
export function loginFromEmail(email: string): string {
  const m = /^(?:\d+\+)?([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))@users\.noreply\.github\.com$/i.exec(email.trim())
  return m ? m[1]! : ''
}

/** A steady colour for a person without a picture, from the name. */
export function personColor(seed: string): string {
  let h = 0
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return LANE_COLORS[h % LANE_COLORS.length]!
}
export const initialOf = (name: string): string => (name.trim()[0] ?? '?').toUpperCase()
