import type { TextKey } from './i18n'
import type { Change, Commit, Problem, WorkView } from './workspace'
import { refChips } from './workspace'

/** Which changed files are ticked. Tracked files start ticked, new (untracked) ones start unticked, and a choice survives a refresh. */
export function nextTicks(changes: Change[], before: Record<string, boolean> | null): Record<string, boolean> {
  const out: Record<string, boolean> = {}
  for (const c of changes) out[c.path] = before && c.path in before ? before[c.path]! : c.code !== '?'
  return out
}
export const tickedPaths = (changes: Change[], ticks: Record<string, boolean>): string[] => changes.filter((c) => ticks[c.path]).map((c) => c.path)
export const setAll = (changes: Change[], on: boolean): Record<string, boolean> => Object.fromEntries(changes.map((c) => [c.path, on]))

export const MAX_TITLE = 72

/** Why Commit cannot be pressed yet, as a text key; empty when it can. The engine checks all of this again. */
export function blocker(view: WorkView, ticked: string[], title: string, amend: boolean): TextKey | '' {
  if (view.changes.some((c) => c.code === 'U')) return 'commit.block.conflicts'
  if (view.operation !== '' && view.operation !== 'merge') return 'commit.block.operation'
  const t = title.trim()
  if (t === '') return 'commit.block.title'
  if (/[\r\n]/.test(t)) return 'commit.block.titleLines'
  if (view.operation === 'merge') return ''
  if (ticked.length === 0 && !amend) return 'commit.block.files'
  return ''
}

/** Amending is only safe while the last commit is not on the remote and no operation is running. */
export function amendBlocker(view: WorkView): TextKey | '' {
  if (view.commits.length === 0 || view.head === '') return 'commit.amend.none'
  if (view.operation !== '') return 'commit.amend.operation'
  const head: Commit | undefined = view.commits.find((c) => c.hash === view.head)
  if (head && refChips(head.refs).some((x) => x.kind === 'remote')) return 'commit.amend.pushed'
  return ''
}

export type Risk = { path: string; why: string }
export type CommitAnswer =
  | { kind: 'risks'; risks: Risk[] }
  | { kind: 'done'; message: string }
  | { kind: 'partial'; message: string; problem: Problem | null }
  | { kind: 'problem'; problem: Problem }

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
export const problemOf = (v: unknown): Problem | null => {
  if (!v || typeof v !== 'object') return null
  const p = v as Record<string, unknown>
  return { title: str(p.title), help: str(p.help), details: str(p.details), fixes: Array.isArray(p.fixes) ? p.fixes.filter((f): f is Record<string, unknown> => !!f && typeof f === 'object').map((f) => ({ id: str(f.id), label: str(f.label) })) : [] }
}

export function parseCommitAnswer(raw: unknown): CommitAnswer {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  if (Array.isArray(r.risks) && r.risks.length > 0) {
    return { kind: 'risks', risks: r.risks.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object').map((x) => ({ path: str(x.path), why: str(x.why) })).filter((x) => x.path !== '') }
  }
  const problem = problemOf(r.problem)
  if (r.committed === true) return problem ? { kind: 'partial', message: str(r.message), problem } : { kind: 'done', message: str(r.message) }
  if (problem) return { kind: 'problem', problem }
  return { kind: 'problem', problem: { title: '', help: '', details: '', fixes: [] } }
}
