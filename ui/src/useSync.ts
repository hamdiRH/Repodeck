import { useCallback, useEffect, useRef, useState } from 'react'
import { fixPlan, parseSyncAnswer, syncBlocker, type SyncKind } from './sync'
import type { Problem, WorkView } from './workspace'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
export type SyncStatus = { tone: 'good' | 'warn' | 'bad'; text: string; problem: Problem | null; retry: SyncKind | null }
type Step = { api: 'git-sync' | 'git-branch'; op: string }

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** Runs Fetch, Pull and Push for one project and keeps the last result. A pull that finds both sides changed waits for the user's choice. */
export function useSync(path: string, view: WorkView | null, ask: Ask, onChanged: () => void) {
  const [busy, setBusy] = useState<SyncKind | 'fix' | ''>('')
  const [status, setStatus] = useState<SyncStatus | null>(null)
  const [diverged, setDiverged] = useState(false)
  const alive = useRef(true)
  const viewRef = useRef(view)
  viewRef.current = view
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  // another project, another story
  useEffect(() => { setStatus(null); setDiverged(false) }, [path])

  const call = useCallback(async (step: Step): Promise<SyncStatus | 'diverged'> => {
    const v = viewRef.current
    try {
      const res = parseSyncAnswer(await ask(step.api, { path, git: { op: step.op, branch: v?.branch ?? '', operation: v?.operation ?? '' } }))
      if (res.kind === 'problem') return { tone: 'bad', text: '', problem: res.problem, retry: null }
      if (res.diverged) return 'diverged'
      return { tone: res.conflicts ? 'warn' : 'good', text: res.message, problem: null, retry: null }
    } catch (e) {
      return { tone: 'bad', text: reason(e), problem: null, retry: null }
    }
  }, [ask, path])

  /** Runs steps in order and stops at the first one that does not work. */
  const chain = useCallback(async (steps: Step[], kind: SyncKind | 'fix', retry: SyncKind | null) => {
    setBusy(kind)
    setStatus(null)
    let last: SyncStatus | 'diverged' = { tone: 'good', text: '', problem: null, retry: null }
    for (const s of steps) {
      last = await call(s)
      if (!alive.current) return
      if (last === 'diverged' || last.tone === 'bad') break
    }
    if (last === 'diverged') setDiverged(true)
    else setStatus(last.tone === 'bad' && last.problem ? { ...last, retry } : last)
    setBusy('')
    onChanged()
  }, [call, onChanged])

  const run = useCallback((kind: SyncKind) => {
    if (syncBlocker(kind, viewRef.current) !== '') return
    void chain([{ api: 'git-sync', op: kind }], kind, kind)
  }, [chain])
  const combine = useCallback((how: 'pull-merge' | 'pull-rebase') => { setDiverged(false); void chain([{ api: 'git-sync', op: how }], 'pull', null) }, [chain])
  const cancelDiverged = useCallback(() => setDiverged(false), [])

  /** A fix button from a problem. "Stash and try again" puts the changes aside, then repeats what failed. */
  const fix = useCallback((id: string, retry: SyncKind | null) => {
    const plan = fixPlan(id)
    if (!plan) return
    if (plan.kind === 'sync') void chain([{ api: 'git-sync', op: 'pull' }], 'fix', null)
    else if (plan.kind === 'branch') void chain([{ api: 'git-branch', op: plan.op }, ...(plan.then ? [{ api: 'git-sync' as const, op: plan.then }] : [])], 'fix', null)
    else if (plan.kind === 'stash-retry' && retry) void chain([{ api: 'git-branch', op: 'stash' }, { api: 'git-sync', op: retry }], 'fix', null)
  }, [chain])

  return { busy, status, diverged, run, combine, cancelDiverged, fix, clear: () => setStatus(null) }
}
