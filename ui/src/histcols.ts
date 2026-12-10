/** Widths of the columns of the history (board: Workspace v2). The message takes what is left. */
export type Cols = { labels: number; graph: number | null; date: number }
export type ColKey = 'labels' | 'graph' | 'date'
export const DEFAULT_COLS: Cols = { labels: 190, graph: null, date: 104 }
export const COL_LIMITS: Record<ColKey, { min: number; max: number }> = { labels: { min: 90, max: 420 }, graph: { min: 48, max: 640 }, date: { min: 64, max: 200 } }
export const AUTO_GRAPH = { min: 56, max: 320 }
export const MIN_MESSAGE = 160
const KEY = 'repodeck-history-cols'

const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(Math.round(v), lo), hi)

/** Width of the graph column: chosen by the user, or what the lanes need (not wider than AUTO_GRAPH.max). */
export const graphColumn = (cols: Cols, natural: number): number => cols.graph ?? clamp(natural, AUTO_GRAPH.min, AUTO_GRAPH.max)

/** The grid of a row: the same text is used for the header, so the columns line up. */
export const template = (cols: Cols, natural: number): string => `${cols.labels}px ${graphColumn(cols, natural)}px minmax(0, 1fr) ${cols.date}px`

/** One column gets a new width inside its own limits. */
export function setWidth(cols: Cols, key: ColKey, width: number): Cols {
  const l = COL_LIMITS[key]
  return { ...cols, [key]: clamp(width, l.min, l.max) }
}

/** Keeps the message wide enough for the window: the columns give way, the widest first. */
export function fitCols(cols: Cols, natural: number, total: number): Cols {
  const out = { ...cols }
  let over = out.labels + graphColumn(out, natural) + out.date + 3 * 10 + 16 + MIN_MESSAGE - total
  for (const k of ['labels', 'graph', 'date'] as const) {
    if (over <= 0) break
    const now = k === 'graph' ? graphColumn(out, natural) : out[k]
    const take = Math.min(over, now - COL_LIMITS[k].min)
    if (take > 0) { out[k] = now - take; over -= take }
  }
  return out
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
export function loadCols(): Cols {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (typeof raw !== 'object' || raw === null) return DEFAULT_COLS
    const r = raw as Record<string, unknown>
    const g = num(r.graph)
    return {
      labels: clamp(num(r.labels) ?? DEFAULT_COLS.labels, COL_LIMITS.labels.min, COL_LIMITS.labels.max),
      graph: g === null ? null : clamp(g, COL_LIMITS.graph.min, COL_LIMITS.graph.max),
      date: clamp(num(r.date) ?? DEFAULT_COLS.date, COL_LIMITS.date.min, COL_LIMITS.date.max),
    }
  } catch {
    return DEFAULT_COLS
  }
}
export function saveCols(c: Cols): void {
  try { localStorage.setItem(KEY, JSON.stringify(c)) } catch { /* it still applies for this session */ }
}
