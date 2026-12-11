import { parsePerson, type Person } from './detail'
import type { TextKey } from './i18n'

/** What the Git workspace screen reads from the engine (`git-view`), made safe to draw. */

export type Ref = { full: string; name: string; kind: 'local' | 'remote' | 'tag'; current: boolean; track: string; hash: string }
export type Stash = { hash: string; ref: string; message: string }
/** A changed file. It can be staged, unstaged or both (staged, then changed again). x is the staged change, y the unstaged one. */
export type Change = { path: string; orig: string; code: string; staged: boolean; unstaged: boolean; x: string; y: string }
export type Commit = { hash: string; parents: string[]; author: string; date: string; email: string; refs: string[]; subject: string; col: number; lines: number[][] }
export type Problem = { title: string; help: string; details: string; fixes: { id: string; label: string }[] }
export type WorkView = {
  branch: string
  upstream: string
  head: string
  ahead: number
  behind: number
  operation: string
  refs: Ref[]
  stashes: Stash[]
  changes: Change[]
  commits: Commit[]
  width: number
  more: boolean
  undo: Undo | null
}
export type Undo = { id: string; kind: string; detail: string }
export type Loaded = { kind: 'view'; view: WorkView } | { kind: 'problem'; problem: Problem }

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0)
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : [])
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

export function parseWorkspace(raw: unknown): Loaded {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  if (r.problem && typeof r.problem === 'object') {
    const p = r.problem as Record<string, unknown>
    return { kind: 'problem', problem: { title: str(p.title), help: str(p.help), details: str(p.details), fixes: list(p.fixes).map((f) => ({ id: str(f.id), label: str(f.label) })) } }
  }
  const v = (r.view && typeof r.view === 'object' ? r.view : {}) as Record<string, unknown>
  return {
    kind: 'view',
    view: {
      branch: str(v.branch),
      upstream: str(v.upstream),
      head: str(v.head),
      ahead: num(v.ahead),
      behind: num(v.behind),
      operation: str(v.operation),
      refs: list(v.refs).map((x) => ({ full: str(x.full), name: str(x.name), kind: (x.kind === 'remote' ? 'remote' : x.kind === 'tag' ? 'tag' : 'local') as Ref['kind'], current: x.current === true, track: str(x.track), hash: str(x.hash) })).filter((x) => x.name !== ''),
      stashes: list(v.stashes).map((x) => ({ hash: str(x.hash), ref: str(x.ref), message: str(x.message) })),
      changes: list(v.changes).map(parseChange).filter((x) => x.path !== ''),
      commits: list(v.commits).map((x) => ({ hash: str(x.hash), parents: strs(x.parents), author: str(x.author), date: str(x.date), email: str(x.email), refs: strs(x.refs), subject: str(x.subject), col: num(x.col), lines: Array.isArray(x.lines) ? x.lines.filter(Array.isArray) as number[][] : [] })).filter((x) => x.hash !== ''),
      width: Math.max(1, num(v.width)),
      more: v.more === true,
      undo: v.undo && typeof v.undo === 'object' && str((v.undo as Record<string, unknown>).id) !== '' ? { id: str((v.undo as Record<string, unknown>).id), kind: str((v.undo as Record<string, unknown>).kind), detail: str((v.undo as Record<string, unknown>).detail) } : null,
    },
  }
}

/** "HEAD -> refs/heads/main" becomes a short label and a kind, so rows can show chips. */
export type RefChip = { label: string; kind: 'head' | 'branch' | 'remote' | 'tag' }
export function refChips(refs: string[]): RefChip[] {
  const out: RefChip[] = []
  for (const raw of refs) {
    let s = raw.trim()
    let head = false
    if (s.startsWith('HEAD -> ')) { head = true; s = s.slice(8) }
    if (s === 'HEAD') { out.push({ label: 'HEAD', kind: 'head' }); continue }
    if (s.startsWith('tag: ')) out.push({ label: s.slice(5).replace(/^refs\/tags\//, ''), kind: 'tag' })
    else if (s.startsWith('refs/remotes/')) { if (!s.endsWith('/HEAD')) out.push({ label: s.slice(13), kind: 'remote' }) }
    else if (s.startsWith('refs/heads/')) out.push({ label: s.slice(11), kind: head ? 'head' : 'branch' })
    else if (s !== '') out.push({ label: s, kind: head ? 'head' : 'branch' })
  }
  return out
}

export const shortHash = (h: string): string => h.slice(0, 7)

/** How long ago, as a key and a number, so the screen can say it in the chosen language. */
export function ago(iso: string, now: number): { key: 'now' | 'minutes' | 'hours' | 'days' | 'date'; n: number } {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return { key: 'date', n: 0 }
  const s = Math.max(0, Math.floor((now - t) / 1000))
  if (s < 60) return { key: 'now', n: 0 }
  if (s < 3600) return { key: 'minutes', n: Math.floor(s / 60) }
  if (s < 86400) return { key: 'hours', n: Math.floor(s / 3600) }
  if (s < 30 * 86400) return { key: 'days', n: Math.floor(s / 86400) }
  return { key: 'date', n: 0 }
}

/** An answer from an older engine has no staged/unstaged flags: then the file counts as unstaged, which is how it was shown before. */
export function parseChange(x: Record<string, unknown>): Change {
  const code = str(x.code)
  const staged = x.staged === true
  const unstaged = typeof x.unstaged === 'boolean' ? x.unstaged : !staged
  return { path: str(x.path), orig: str(x.orig), code, staged, unstaged, x: str(x.x) || (staged ? code : ''), y: str(x.y) || (unstaged ? code : '') }
}

export const CHANGE_TONE: Record<string, 'warn' | 'ok' | 'bad' | 'muted'> = { M: 'warn', A: 'ok', D: 'bad', R: 'warn', U: 'bad', '?': 'muted' }

/** The workspace address carries the project: `#/workspace?p=<folder>`. */
export const workspaceHash = (path: string): string => `#/workspace?p=${encodeURIComponent(path)}`
export function pathFromHash(hash: string): string {
  const q = hash.split('?')[1] ?? ''
  const p = new URLSearchParams(q).get('p')
  return p ?? ''
}

export type CommitFile = { path: string; orig: string; code: string }
export type CommitDetail = {
  hash: string; author: string; date: string; message: string; files: CommitFile[]
  authorPerson: Person; committer: Person; committedDate: string; parents: string[]; coAuthors: Person[]
}
const person = (v: unknown, fallback: Person): Person => {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  return typeof o.name === 'string' || typeof o.email === 'string' ? { name: str(o.name), email: str(o.email) } : fallback
}
export function parseCommitInfo(raw: unknown): CommitDetail | null {
  const r = (raw && typeof raw === 'object' ? (raw as Record<string, unknown>).info : null) as Record<string, unknown> | null
  if (!r || typeof r !== 'object' || typeof r.hash !== 'string') return null
  const authorPerson = person(r.authorPerson, parsePerson(str(r.author)))
  return {
    hash: r.hash, author: str(r.author), date: str(r.date), message: str(r.message),
    files: list(r.files).map((x) => ({ path: str(x.path), orig: str(x.orig), code: str(x.code) })).filter((x) => x.path !== ''),
    authorPerson, committer: person(r.committer, authorPerson), committedDate: str(r.committedDate) || str(r.date),
    parents: Array.isArray(r.parents) ? r.parents.filter((x): x is string => typeof x === 'string' && /^[0-9a-f]{40,64}$/.test(x)) : [],
    coAuthors: list(r.coAuthors).map((x) => ({ name: str(x.name), email: str(x.email) })).filter((x) => x.email !== ''),
  }
}
export const parseDiffText = (raw: unknown): string => (raw && typeof raw === 'object' && typeof (raw as Record<string, unknown>).diff === 'string' ? ((raw as Record<string, unknown>).diff as string) : '')

const CODE_KEYS: Record<string, TextKey> = { M: 'ws.code.M', A: 'ws.code.A', D: 'ws.code.D', R: 'ws.code.R', U: 'ws.code.U', '?': 'ws.code.?', C: 'ws.code.A' }
export const codeText = (code: string): TextKey => CODE_KEYS[code] ?? 'ws.code.M'
