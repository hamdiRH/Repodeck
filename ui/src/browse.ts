export type BrowseEntry = { name: string; path: string; dir: boolean }
export type Listing = { path: string; parent: string; entries: BrowseEntry[]; roots: boolean; truncated: boolean }

/** Reads the engine's `browse` answer; anything unexpected becomes an empty list. */
export function parseListing(raw: unknown): Listing {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const entries: BrowseEntry[] = []
  if (Array.isArray(r.entries)) {
    for (const e of r.entries) {
      if (!e || typeof e !== 'object') continue
      const o = e as Record<string, unknown>
      if (typeof o.name === 'string' && typeof o.path === 'string') entries.push({ name: o.name, path: o.path, dir: o.dir === true })
    }
  }
  return { path: typeof r.path === 'string' ? r.path : '', parent: typeof r.parent === 'string' ? r.parent : '', entries, roots: r.roots === true, truncated: r.truncated === true }
}

/** Where the chooser opens: the folder of a typed file path, or the typed folder, or the list of places. */
export function startFolder(value: string, mode: 'folder' | 'file'): string {
  const v = value.trim().replace(/^"|"$/g, '')
  if (!/^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(v)) return ''
  if (mode === 'folder') return v
  const cut = Math.max(v.lastIndexOf('\\'), v.lastIndexOf('/'))
  if (cut < 0) return ''
  const head = v.slice(0, cut)
  return /^[A-Za-z]:$/.test(head) ? `${head}\\` : head === '' ? '/' : head
}
