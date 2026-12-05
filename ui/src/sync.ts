import type { TextKey } from './i18n'
import { problemOf } from './staging'
import type { Problem, WorkView } from './workspace'

/** Fetch, Pull and Push. The engine never forces a push; it checks everything again. */
export type SyncKind = 'fetch' | 'pull' | 'push'

/** Why a button cannot be pressed now; empty when it can. */
export function syncBlocker(kind: SyncKind, view: WorkView | null): TextKey | '' {
  if (!view) return 'sync.block.none'
  if (kind === 'fetch') return ''
  if (view.operation !== '') return 'sync.block.operation'
  if (view.branch === '') return 'sync.block.detached'
  if (kind === 'push' && view.upstream !== '' && view.ahead === 0) return 'sync.block.nothing'
  return ''
}

/** Push says Publish while the branch has no remote branch yet. */
export const pushLabel = (view: WorkView | null): 'sync.push' | 'sync.publish' => (view && view.upstream === '' ? 'sync.publish' : 'sync.push')

export type SyncAnswer = { kind: 'ok'; message: string; diverged: boolean; conflicts: boolean } | { kind: 'problem'; problem: Problem }

export function parseSyncAnswer(raw: unknown): SyncAnswer {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const problem = problemOf(r.problem)
  if (problem) return { kind: 'problem', problem }
  const message = typeof r.message === 'string' ? r.message : ''
  return { kind: 'ok', message, diverged: r.diverged === true, conflicts: message.startsWith('Conflicts found') }
}

/** What a "fix" button of a problem does. Unknown fixes are not shown, so a button never does something unexpected. */
export type FixPlan =
  | { kind: 'sync'; op: 'pull' }
  | { kind: 'branch'; op: 'publish' | 'unlock' | 'untrack'; then: '' }
  | { kind: 'branch'; op: 'track-pull'; then: 'pull' }
  | { kind: 'stash-retry' }
  | { kind: 'link'; href: string }

export function fixPlan(id: string): FixPlan | null {
  switch (id) {
    case 'pull': return { kind: 'sync', op: 'pull' }
    case 'publish': case 'unlock': case 'untrack': return { kind: 'branch', op: id, then: '' }
    case 'track-pull': return { kind: 'branch', op: 'track-pull', then: 'pull' }
    case 'stash-retry': return { kind: 'stash-retry' }
    case 'signin': return { kind: 'link', href: '#/accounts' }
    default: return null
  }
}
