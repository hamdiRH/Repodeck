/** Folder scan helpers: cleaning the folder list, reading progress, and describing a result. */

export const MIN_DEPTH = 1
export const MAX_DEPTH = 12

/** A path the engine will accept: a drive path (C:\code), a network path (\\server\share) or an absolute Unix path. */
export function isAbsolutePath(p: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(p) || p.startsWith('\\\\') || p.startsWith('/')
}

/** Removes quotes and spaces around a typed or pasted path, as Windows "Copy as path" adds quotes. */
export function cleanPath(raw: string): string {
  return raw.trim().replace(/^"+|"+$/g, '').trim()
}

const same = (a: string, b: string): boolean => a.replace(/[\\/]+$/, '').toLowerCase() === b.replace(/[\\/]+$/, '').toLowerCase()

export type AddResult = { ok: true; folders: string[] } | { ok: false; reason: 'empty' | 'relative' | 'duplicate' }

/** Adds a typed folder to the list, refusing empty, relative and repeated ones. */
export function addFolder(list: string[], raw: string): AddResult {
  const p = cleanPath(raw)
  if (p === '') return { ok: false, reason: 'empty' }
  if (!isAbsolutePath(p)) return { ok: false, reason: 'relative' }
  if (list.some((x) => same(x, p))) return { ok: false, reason: 'duplicate' }
  return { ok: true, folders: [...list, p] }
}

export function clampDepth(n: number): number {
  return Number.isFinite(n) ? Math.min(MAX_DEPTH, Math.max(MIN_DEPTH, Math.floor(n))) : 5
}

export type ScanRow = { folder: string; state: 'waiting' | 'scanning' | 'done'; found: number }
export type ScanProgress = { running: boolean; visited: number; found: number; fresh: number; folder: string; path: string; rows: ScanRow[]; stopped: boolean }

export const NO_PROGRESS: ScanProgress = { running: false, visited: 0, found: 0, fresh: 0, folder: '', path: '', rows: [], stopped: false }

export function parseProgress(raw: unknown): ScanProgress {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0)
  const rows: ScanRow[] = []
  if (Array.isArray(r.rows)) {
    for (const x of r.rows) {
      if (!x || typeof x !== 'object') continue
      const o = x as Record<string, unknown>
      if (typeof o.folder !== 'string') continue
      rows.push({ folder: o.folder, state: o.state === 'scanning' || o.state === 'done' ? o.state : 'waiting', found: n(o.found) })
    }
  }
  return { running: r.running === true, visited: n(r.visited), found: n(r.found), fresh: n(r.new), folder: typeof r.folder === 'string' ? r.folder : '', path: typeof r.path === 'string' ? r.path : '', rows, stopped: r.stopped === true }
}

export type ScanResult = { added: number; addedPaths: string[]; total: number; stopped: boolean }

export function parseResult(raw: Record<string, unknown>): ScanResult {
  const paths = Array.isArray(raw.addedPaths) ? raw.addedPaths.filter((x): x is string => typeof x === 'string') : []
  const added = typeof raw.added === 'number' ? raw.added : paths.length
  const total = Array.isArray(raw.repos) ? raw.repos.length : 0
  return { added, addedPaths: paths, total, stopped: raw.stopped === true }
}

/** The last part of a path, for short lists. */
export function leaf(p: string): string {
  const parts = p.split(/[\\/]+/).filter(Boolean)
  return parts[parts.length - 1] ?? p
}

/** How far the scan is, from the folders that are finished (the engine cannot know how big a folder is before it walks it). A folder being walked counts as half. */
export function scanPercent(rows: ScanRow[]): number {
  if (rows.length === 0) return 0
  const done = rows.filter((r) => r.state === 'done').length
  const busy = rows.some((r) => r.state === 'scanning') ? 0.5 : 0
  return Math.min(100, Math.round(((done + busy) / rows.length) * 100))
}

/** The row of a folder in the progress, matched without caring for case or a trailing slash. */
export function rowOf(rows: ScanRow[], folder: string): ScanRow | undefined {
  const k = (x: string) => x.replace(/[\\/]+$/, '').toLowerCase()
  return rows.find((r) => k(r.folder) === k(folder))
}
