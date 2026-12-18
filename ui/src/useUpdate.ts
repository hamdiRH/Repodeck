import { useCallback, useEffect, useRef, useState } from 'react'
import type { EngineStatus } from './useEngine'
import { applyUpdate, CHECK_EVERY_MS, checkForUpdate, getInvoke, parseProgress, type UpdateState } from './api/update'

/** Checks for an update when the engine is up, then every 24 hours. Only in the desktop window (it knows the install kind). */
export function useUpdate(status: EngineStatus, auto: boolean | null = true): { state: UpdateState; apply: () => void; check: () => void; cancel: () => void; checkedAt: number | null } {
  const [state, setState] = useState<UpdateState>({ step: 'idle' })
  const busy = useRef(false)
  const abort = useRef<AbortController | null>(null)
  const [checkedAt, setCheckedAt] = useState<number | null>(null)
  const engine = status.kind === 'connected' ? status.engine : null
  const kind = engine?.conn.kind

  useEffect(() => {
    // `auto` is null until the settings are known, and false when the person switched automatic checks off (Check now still works).
    if (!engine || !kind || auto !== true) return
    let alive = true
    const run = async () => {
      if (busy.current) return // never replace the card while an update is being installed
      const next = await checkForUpdate(engine, kind)
      if (alive && !busy.current) { setState(next); setCheckedAt(Date.now()) }
    }
    void run()
    const timer = window.setInterval(() => void run(), CHECK_EVERY_MS)
    return () => { alive = false; window.clearInterval(timer) }
  }, [engine, kind, auto])

  const apply = useCallback(() => {
    if (!engine || !kind) return
    if (state.step !== 'available' && state.step !== 'error') return
    if (!state.info) return
    busy.current = true
    const ctl = new AbortController()
    abort.current = ctl
    void applyUpdate(engine, kind, getInvoke(), state.info, (s) => {
      if (s.step === 'error' || s.step === 'available') busy.current = false
      setState(s)
    }, ctl.signal)
  }, [engine, kind, state])

  /** The "Check now" button. Shows "checking" first, and never replaces the card while an update is being installed. */
  const check = useCallback(() => {
    if (busy.current) return
    if (!engine || !kind) { setState({ step: 'off', reason: 'Updates are only checked from the Repodeck window.' }); return }
    const ctl = new AbortController()
    abort.current = ctl
    setState({ step: 'checking' })
    void checkForUpdate(engine, kind, ctl.signal).then((next) => { if (!busy.current) { setState(next); if (next.step !== 'idle') setCheckedAt(Date.now()) } })
  }, [engine, kind])

  /** Cancel while checking or while the file downloads (not once it is being installed). */
  const cancel = useCallback(() => {
    if (state.step === 'working' && state.phase !== 'downloading') return
    abort.current?.abort()
  }, [state])

  // while the file downloads, ask the engine how far it is
  useEffect(() => {
    if (!engine || state.step !== 'working' || state.phase !== 'downloading') return
    const id = window.setInterval(() => {
      engine.call('update-progress').then((r) => {
        const p = parseProgress(r)
        if (p) setState((s) => (s.step === 'working' && s.phase === 'downloading' ? { ...s, progress: p } : s))
      }, () => undefined)
    }, 400)
    return () => window.clearInterval(id)
  }, [engine, state.step, state.step === 'working' ? state.phase : ''])

  return { state, apply, check, cancel, checkedAt }
}
