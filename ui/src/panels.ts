/** Sizes of the left and right panels of the workspace (board: Workspace v2). The middle panel takes what is left. */
export type Sizes = { left: number; right: number }
export const DEFAULTS: Sizes = { left: 236, right: 348 }
export const LIMITS = { left: { min: 200, max: 420 }, right: { min: 280, max: 560 } } as const
export const MIN_CENTER = 360
export const HANDLE = 10
const KEY = 'repodeck-panels'

const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), Math.max(lo, hi))

/** Keeps both panels inside their own limits and leaves the middle panel at least MIN_CENTER wide when the window allows it. */
export function fit(sizes: Sizes, total: number): Sizes {
  let left = clamp(Math.round(sizes.left), LIMITS.left.min, LIMITS.left.max)
  let right = clamp(Math.round(sizes.right), LIMITS.right.min, LIMITS.right.max)
  const room = total - 2 * HANDLE - MIN_CENTER
  if (left + right > room) {
    let over = left + right - room
    const takeRight = Math.min(over, right - LIMITS.right.min)
    right -= takeRight
    over -= takeRight
    left -= Math.min(over, left - LIMITS.left.min)
  }
  return { left, right }
}

/** A drag of the left handle moves right by +delta; a drag of the right handle moves left by +delta, so the panel grows when the handle moves away from it. */
export function dragged(sizes: Sizes, side: 'left' | 'right', start: number, delta: number, total: number): Sizes {
  const other = side === 'left' ? sizes.right : sizes.left
  const lim = LIMITS[side]
  // the panel being dragged stops where the middle panel would get too narrow; the other panel never moves
  const room = total - 2 * HANDLE - MIN_CENTER - other
  const wanted = start + (side === 'left' ? delta : -delta)
  return { ...sizes, [side]: clamp(Math.round(wanted), lim.min, Math.min(lim.max, room)) }
}

export const parseSizes = (raw: unknown): Sizes => {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return { left: clamp(num(r.left, DEFAULTS.left), LIMITS.left.min, LIMITS.left.max), right: clamp(num(r.right, DEFAULTS.right), LIMITS.right.min, LIMITS.right.max) }
}

export function loadSizes(): Sizes {
  try {
    return parseSizes(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
  } catch {
    return { ...DEFAULTS } // storage can be blocked or hold something else
  }
}

export function saveSizes(sizes: Sizes): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(sizes))
  } catch {
    /* the sizes still apply for this session */
  }
}

export const columns = (s: Sizes): string => `${s.left}px ${HANDLE}px minmax(0, 1fr) ${HANDLE}px ${s.right}px`
