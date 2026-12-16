import type { AppState, Project } from './api/state'

/** What `git-status` says about one project. */
export type GitInfo = { branch: string; changed: number; ahead: number; behind: number; upstream: boolean; error: boolean }

export function parseGitStatuses(raw: unknown): Record<string, GitInfo> {
  const r = (raw && typeof raw === 'object' ? (raw as Record<string, unknown>).git : null) as Record<string, unknown> | null
  const out: Record<string, GitInfo> = {}
  if (!r || typeof r !== 'object') return out
  const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0)
  for (const [path, v] of Object.entries(r)) {
    const g = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
    out[path] = { branch: typeof g.branch === 'string' ? g.branch : '', changed: n(g.changed), ahead: n(g.ahead), behind: n(g.behind), upstream: g.upstream === true, error: g.error === true }
  }
  return out
}

/** The most important thing to say about a project. */
export type StatusKind = 'missing' | 'error' | 'unknown' | 'changed' | 'behind' | 'ahead' | 'clean'

export function statusOf(p: Project, git: GitInfo | undefined): StatusKind {
  if (p.missing) return 'missing'
  if (!git) return 'unknown'
  if (git.error) return 'error'
  if (git.changed > 0) return 'changed'
  if (git.behind > 0) return 'behind'
  if (git.ahead > 0) return 'ahead'
  return 'clean'
}

export type StatusFilter = 'all' | 'changed' | 'pull' | 'push' | 'problem'
export const STATUS_FILTERS: StatusFilter[] = ['all', 'changed', 'pull', 'push', 'problem']

export type Filters = { query: string; status: StatusFilter; favorites: boolean; recent: boolean; tag: string; collection: string }
export const NO_FILTERS: Filters = { query: '', status: 'all', favorites: false, recent: false, tag: '', collection: '' }

/** The Recent chip shows projects opened in the last 30 days. */
export const RECENT_DAYS = 30

/** Projects opened within the Recent window. `now` is in seconds since 1970. */
export function recentCount(s: AppState, now: number = Date.now() / 1000): number {
  return s.projects.filter((p) => (s.opened[p.path] ?? 0) >= now - RECENT_DAYS * 86400).length
}

const hasStatus = (f: StatusFilter, k: StatusKind, g: GitInfo | undefined): boolean => {
  switch (f) {
    case 'all': return true
    case 'changed': return k === 'changed'
    case 'pull': return (g?.behind ?? 0) > 0 && !(k === 'missing' || k === 'error')
    case 'push': return (g?.ahead ?? 0) > 0 && !(k === 'missing' || k === 'error')
    case 'problem': return k === 'missing' || k === 'error'
  }
}

/** Applies the search and filters, then lists favourites first and the rest by name. */
export function visibleProjects(s: AppState, git: Record<string, GitInfo>, f: Filters, now: number = Date.now() / 1000): Project[] {
  const q = f.query.trim().toLowerCase()
  const inCollection = f.collection ? new Set(s.collections.find((c) => c.id === f.collection)?.paths ?? []) : null
  const fav = new Set(s.favorites)
  const list = s.projects.filter((p) => {
    const tags = s.tags[p.path] ?? []
    if (q && ![p.name, p.github, p.path, ...tags].some((x) => x.toLowerCase().includes(q))) return false
    if (f.favorites && !fav.has(p.path)) return false
    if (f.recent && (s.opened[p.path] ?? 0) < now - RECENT_DAYS * 86400) return false
    if (f.tag && !tags.some((t) => t.toLowerCase() === f.tag.toLowerCase())) return false
    if (inCollection && !inCollection.has(p.path)) return false
    return hasStatus(f.status, statusOf(p, git[p.path]), git[p.path])
  })
  // Recent lists the last opened first; everything else keeps favourites first, then names.
  if (f.recent) return list.sort((a, b) => (s.opened[b.path] ?? 0) - (s.opened[a.path] ?? 0) || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.path.localeCompare(b.path))
  return list.sort((a, b) => Number(fav.has(b.path)) - Number(fav.has(a.path)) || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.path.localeCompare(b.path))
}

/** Every tag in use with how many projects have it, most used first. */
export function tagCounts(s: AppState): { tag: string; count: number }[] {
  const seen = new Map<string, { tag: string; count: number }>()
  for (const p of s.projects) {
    for (const t of s.tags[p.path] ?? []) {
      const k = t.toLowerCase()
      const e = seen.get(k)
      if (e) e.count++
      else seen.set(k, { tag: t, count: 1 })
    }
  }
  return [...seen.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
}

/** Turns "work, Client A" into tags. Mirrors the engine rules (8 tags, 24 characters); the engine checks again. */
export function parseTagInput(text: string): { tags: string[]; error: 'tooMany' | 'tooLong' | '' } {
  const tags: string[] = []
  for (const raw of text.split(/[,\n]/)) {
    const t = raw.trim().replace(/\s+/g, ' ')
    if (t === '') continue
    if (Array.from(t).length > 24) return { tags, error: 'tooLong' }
    if (!tags.some((x) => x.toLowerCase() === t.toLowerCase())) tags.push(t)
  }
  return { tags, error: tags.length > 8 ? 'tooMany' : '' }
}

export function accountLabelOf(p: Project, s: AppState): { label: string; isDefault: boolean } {
  const id = p.account || s.defaultAccount
  const a = s.accounts.find((x) => x.id === id)
  return { label: a ? a.label || a.username : '', isDefault: p.account === '' }
}

/** Projects shown on one page of the list. */
export const PAGE_SIZE = 12

/** The part of the list for a page (1 is the first). A page past the end is pulled back to the last one. */
export function pageOf<T>(list: T[], page: number): { items: T[]; page: number; pages: number; from: number; to: number } {
  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE))
  const at = Math.min(Math.max(1, Math.floor(page) || 1), pages)
  const start = (at - 1) * PAGE_SIZE
  const items = list.slice(start, start + PAGE_SIZE)
  return { items, page: at, pages, from: list.length === 0 ? 0 : start + 1, to: start + items.length }
}

/** The page buttons to draw: always the first and last, and two either side of the current one. 0 means "...". */
export function pageButtons(page: number, pages: number): number[] {
  const out: number[] = []
  for (let n = 1; n <= pages; n++) {
    if (n === 1 || n === pages || Math.abs(n - page) <= 2) out.push(n)
    else if (out[out.length - 1] !== 0) out.push(0)
  }
  return out
}

/** A fixed colour for a tag, picked from its name so it stays the same. */
export function tagColor(tag: string): string {
  let h = 0
  for (const ch of tag.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return TILES[h % TILES.length]!
}

const TILES = ['#6D4AFF', '#2D6BE0', '#0E8F8F', '#B23A6E', '#9A5B00', '#2F8F5B']

/** The coloured square of a project: its account's colour, or one picked from its name so it stays the same. */
export function tileColor(p: Project, s: AppState): string {
  const a = s.accounts.find((x) => x.id === (p.account || s.defaultAccount))
  if (a && /^#[0-9a-fA-F]{6}$/.test(a.color)) return a.color
  let h = 0
  for (const ch of p.name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return TILES[h % TILES.length]!
}

/** The letter in the square: the first letter or digit of the name. */
export function tileLetter(name: string): string {
  const m = /[\p{L}\p{N}]/u.exec(name)
  return m ? m[0].toUpperCase() : '?'
}
