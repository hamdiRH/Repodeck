import { useCallback, useEffect, useRef, useState } from 'react'
import type { EngineStatus } from './useEngine'
import { applyUpdate, CHECK_EVERY_MS, checkForUpdate, getInvoke, type UpdateState } from './api/update'

/** Checks for an update when the engine is up, then every 24 hours. Only in the desktop window (it knows the install kind). */
export function useUpdate(status: EngineStatus, auto: boolean | null = true): { state: UpdateState; apply: () => void; check: () => void } {
  const [state, setState] = useState<UpdateState>({ step: 'idle' })
  const busy = useRef(false)
  const engine = status.kind === 'connected' ? status.engine : null
  const kind = engine?.conn.kind

  useEffect(() => {
    // `auto` is null until the settings are known, and false when the person switched automatic checks off (Check now still works).
    if (!engine || !kind || auto !== true) return
    let alive = true
    const run = async () => {
      if (busy.current) return // never replace the card while an update is being installed
      const next = await checkForUpdate(engine, kind)
      if (alive && !busy.current) setState(next)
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
    void applyUpdate(engine, kind, getInvoke(), state.info, (s) => {
      if (s.step === 'error') busy.current = false
      setState(s)
    })
  }, [engine, kind, state])

  /** The "Check now" button. Shows "checking" first, and never replaces the card while an update is being installed. */
  const check = useCallback(() => {
    if (busy.current) return
    if (!engine || !kind) { setState({ step: 'off', reason: 'Updates are only checked from the Repodeck window.' }); return }
    setState({ step: 'checking' })
    void checkForUpdate(engine, kind).then((next) => { if (!busy.current) setState(next) })
  }, [engine, kind])

  return { state, apply, check }
}
