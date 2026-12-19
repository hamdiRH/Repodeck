import type { Account, AppState, Project } from './api/state'

const OWNER = /^[A-Za-z0-9][A-Za-z0-9_-]{0,38}$/
const NAME = /^[A-Za-z0-9_.-]+$/

export type RepoRef = { owner: string; repo: string; path: string }

/** Reads "owner/repo", a web address or an SSH address. Mirrors the engine (it checks again). */
export function parseRepoInput(text: string): RepoRef | null {
  let s = text.trim().replace(/\/+$/, '')
  s = s.replace(/^(?:https?:\/\/(?:[^/@]+@)?github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)/i, '').replace(/\.git$/i, '')
  const parts = s.split('/')
  if (parts.length !== 2) return null
  const [owner, repo] = parts as [string, string]
  if (!OWNER.test(owner) || !NAME.test(repo) || repo.replace(/\./g, '') === '') return null
  return { owner, repo, path: `${owner}/${repo}` }
}

export type Suggestion = { id: string; reason: 'rule' | 'username' | 'default' | 'none' }

/** Which account to use for a repository owner: the user's own owner rule, then an account with that username, then the default. */
export function suggestAccount(s: AppState, owner: string): Suggestion {
  const o = owner.toLowerCase()
  const exists = (id: string): boolean => s.accounts.some((a) => a.id === id)
  const rule = s.rules.find((r) => r.type === 'owner' && r.value.toLowerCase() === o && exists(r.account))
  if (rule) return { id: rule.account, reason: 'rule' }
  const same = s.accounts.find((a) => a.username.toLowerCase() === o)
  if (same) return { id: same.id, reason: 'username' }
  if (exists(s.defaultAccount)) return { id: s.defaultAccount, reason: 'default' }
  return { id: s.accounts[0]?.id ?? '', reason: s.accounts.length ? 'default' : 'none' }
}

export type RemoteRepo = { name: string; private: boolean; description: string; updated: string }

export function parseRepoList(raw: unknown): RemoteRepo[] {
  const list = raw && typeof raw === 'object' ? (raw as Record<string, unknown>).repos : null
  if (!Array.isArray(list)) return []
  const out: RemoteRepo[] = []
  for (const r of list) {
    if (!r || typeof r !== 'object') continue
    const o = r as Record<string, unknown>
    if (typeof o.name !== 'string' || parseRepoInput(o.name) === null) continue
    out.push({ name: o.name, private: o.private === true, description: typeof o.description === 'string' ? o.description : '', updated: typeof o.updated === 'string' ? o.updated : '' })
  }
  return out
}

export function filterRepos(list: RemoteRepo[], query: string): RemoteRepo[] {
  const q = query.trim().toLowerCase()
  return q === '' ? list : list.filter((r) => r.name.toLowerCase().includes(q) || r.description.toLowerCase().includes(q))
}

/** The account that is really used for a project: its own choice, or the default. */
export function effectiveAccountId(p: Project, s: AppState): string {
  return p.account || s.defaultAccount
}

/** When the project belongs to the GitHub owner of another account than the one in use, that other account. */
export function betterAccount(p: Project, s: AppState): Account | null {
  const owner = p.github.split('/')[0]?.toLowerCase() ?? ''
  if (owner === '') return null
  const now = effectiveAccountId(p, s)
  if (s.accounts.some((a) => a.id === now && a.username.toLowerCase() === owner)) return null
  return s.accounts.find((a) => a.id !== now && a.username.toLowerCase() === owner) ?? null
}

export const accountName = (a: Account): string => a.label || a.username
export const isAbsolute = (p: string): boolean => /^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(p.trim())

/** What the card of a repository shows as its pill: cloned already (a project with that GitHub name exists), private or public. */
export type RepoPill = 'disk' | 'private' | 'public'
export function repoPill(r: RemoteRepo, s: AppState): RepoPill {
  if (s.projects.some((p) => p.github.toLowerCase() === r.name.toLowerCase())) return 'disk'
  return r.private ? 'private' : 'public'
}

/** Is this card the one in the address field? (case does not matter, like GitHub) */
export function isPicked(r: RemoteRepo, input: string): boolean {
  const ref = parseRepoInput(input)
  return ref !== null && ref.path.toLowerCase() === r.name.toLowerCase()
}
