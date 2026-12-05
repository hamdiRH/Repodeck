/** Drawing the commit graph. The engine decides the lanes; this only turns them into shapes. */

export const ROW = 44
export const LANE_COLORS = ['#8B6CFF', '#22D3EE', '#34D399', '#F5B942', '#FF6B86', '#6BA7FF']
const PAD = 14
const MAX_WIDTH = 168

/** Distance between lanes: 28 px as designed, squeezed when there are many lanes so the graph stays inside its column. */
export function laneGap(lanes: number): number {
  return lanes <= 1 ? 0 : Math.min(28, (MAX_WIDTH - 2 * PAD) / (lanes - 1))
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
