import type { TextKey } from './i18n'
import { problemOf } from './staging'
import type { Problem, Ref, WorkView } from './workspace'

/** Branch and stash helpers. The engine checks everything again; these only keep the screen honest and friendly. */

/** Case-free filter on the name. An empty filter keeps everything. */
export function filterRefs(refs: Ref[], query: string): Ref[] {
  const q = query.trim().toLowerCase()
  return q === '' ? refs : refs.filter((r) => r.name.toLowerCase().includes(q))
}

/** Why a new branch name cannot be used; empty when it can. */
export function nameProblem(name: string, locals: string[], keep = ''): TextKey | '' {
  if (name.trim() === '') return 'branch.name.empty'
  if (/\s/.test(name)) return 'branch.name.space'
  // eslint-disable-next-line no-control-regex
  if (/[~^:?*[\\\u0000-\u001f\u007f]/.test(name) || name.includes('..') || name.includes('@{') || name === '@') return 'branch.name.chars'
  if (name.startsWith('-') || name.startsWith('/') || name.endsWith('/') || name.endsWith('.') || name.endsWith('.lock') || name.includes('//') || name.split('/').some((p) => p.startsWith('.') || p.endsWith('.lock'))) return 'branch.name.shape'
  if (name !== keep && locals.includes(name)) return 'branch.name.exists'
  return ''
}

export type Act = 'switch' | 'merge' | 'rebase' | 'rename' | 'delete' | 'branch'
export type Choice = { id: Act; blocked: TextKey | '' }

/** What can be done with one branch, remote branch or tag, and why a choice is not possible right now. */
export function actionsFor(ref: Ref, view: WorkView): Choice[] {
  const busy: TextKey | '' = view.operation !== '' ? 'branch.block.operation' : ''
  const out: Choice[] = []
  const current = ref.kind === 'local' && ref.current
  if (!current) out.push({ id: 'switch', blocked: busy })
  if (ref.kind !== 'tag' && !current) out.push({ id: 'merge', blocked: busy || (view.branch === '' ? 'branch.block.detached' : '') })
  if (ref.kind !== 'tag' && !current) out.push({ id: 'rebase', blocked: busy || (view.branch === '' ? 'branch.block.detached' : '') })
  out.push({ id: 'branch', blocked: busy })
  if (ref.kind === 'local') {
    out.push({ id: 'rename', blocked: '' })
    out.push({ id: 'delete', blocked: current ? 'branch.block.current' : '' })
  }
  return out
}

/** Why changes cannot be put aside in a stash right now. */
export function stashBlocker(view: WorkView): TextKey | '' {
  if (view.operation !== '') return 'branch.block.operation'
  if (view.changes.length === 0) return 'branch.stash.none'
  return ''
}

export type BranchAnswer = { kind: 'ok'; message: string; conflicts: boolean } | { kind: 'problem'; problem: Problem }

export function parseBranchAnswer(raw: unknown): BranchAnswer {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const problem = problemOf(r.problem)
  if (problem) return { kind: 'problem', problem }
  const message = typeof r.message === 'string' ? r.message : ''
  return { kind: 'ok', message, conflicts: message.startsWith('Conflicts found') }
}
