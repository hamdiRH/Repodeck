import type { TextKey } from './i18n'
import { parseBranchAnswer } from './branches'
import type { Problem, Undo, WorkView } from './workspace'

/** Undo, saved copies (Recover) and Discard. Everything that overwrites files is saved first by the engine. */

const KINDS = ['commit', 'merge', 'rebase', 'pull', 'cherry-pick', 'revert', 'checkout', 'create', 'delete', 'rename', 'stash', 'discard', 'patch', 'hunk', 'reset', 'tag', 'restore', 'ignore'] as const
/** The words for "what Undo would take back"; an unknown kind still gets a safe, general sentence. */
export const undoKey = (kind: string): TextKey => ((KINDS as readonly string[]).includes(kind) ? `undo.kind.${kind}` : 'undo.kind.other') as TextKey
export const undoKinds = KINDS

/** Why Undo cannot be pressed; empty when it can. The engine refuses again if anything changed. */
export function undoBlocker(view: WorkView): TextKey | '' {
  if (!view.undo) return 'undo.none'
  if (view.operation !== '') return 'undo.operation'
  return ''
}
export const undoDetail = (u: Undo): string => u.detail

/** Discard all returns every changed file to the last commit, so it needs files, no conflicts and no operation. */
export function discardBlocker(view: WorkView): TextKey | '' {
  if (view.changes.length === 0) return 'discard.none'
  if (view.operation !== '') return 'discard.operation'
  if (view.changes.some((c) => c.code === 'U')) return 'discard.conflicts'
  return ''
}

export type Saved = { ref: string; when: string; kind: 'commit' | 'files'; title: string; files: string[]; usable: boolean }
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

export function parseSaved(raw: unknown): Saved[] {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  if (!Array.isArray(r.saved)) return []
  return r.saved.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
    .map((x) => ({ ref: str(x.ref), when: str(x.when), kind: (x.kind === 'files' ? 'files' : 'commit') as Saved['kind'], title: str(x.title), files: Array.isArray(x.files) ? x.files.filter((f): f is string => typeof f === 'string') : [], usable: x.usable !== false }))
    .filter((x) => x.ref !== '')
}

/** A short line for a saved copy: its title, or its first files. */
export function savedSummary(s: Saved, max = 3): { title: string; more: number } {
  if (s.kind === 'commit') return { title: s.title, more: 0 }
  return { title: s.files.slice(0, max).join(', '), more: Math.max(0, s.files.length - max) }
}

export type Outcome = { ok: true; message: string } | { ok: false; problem: Problem | null; reason: string }
type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>

/** One change to the repository. Always says what the user was looking at, so the engine can refuse if it moved. */
export async function writeGit(ask: Ask, action: string, path: string, view: WorkView, git: Record<string, unknown>): Promise<Outcome> {
  try {
    const res = parseBranchAnswer(await ask(action, { path, git: { ...git, branch: view.branch, operation: view.operation } }))
    return res.kind === 'problem' ? { ok: false, problem: res.problem, reason: '' } : { ok: true, message: res.message }
  } catch (e) {
    return { ok: false, problem: null, reason: e instanceof Error ? e.message : String(e) }
  }
}
