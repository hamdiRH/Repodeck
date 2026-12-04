import { useCallback, useEffect, useRef, useState } from 'react'
import { t } from './i18n'
import { AppStore, type Snapshot } from './api/state'
import type { EngineStatus } from './useEngine'

const EMPTY: Snapshot = { state: null, busy: false, error: '', message: '' }

/** Gives screens the engine data. Offline means `state` stays null and screens show their offline text. */
export function useAppState(status: EngineStatus): Snapshot & { run: AppStore['run']; ask: AppStore['ask']; refresh: () => Promise<void> } {
  const storeRef = useRef<AppStore | null>(null)
  const [snap, setSnap] = useState<Snapshot>(EMPTY)
  const engine = status.kind === 'connected' ? status.engine : null

  useEffect(() => {
    if (!engine) { storeRef.current = null; setSnap(EMPTY); return }
    const store = new AppStore(engine)
    storeRef.current = store
    const off = store.subscribe(() => setSnap(store.get()))
    void store.refresh()
    return off
  }, [engine])

  const run = useCallback((action: string, body: Record<string, unknown> = {}) => storeRef.current?.run(action, body) ?? Promise.resolve(null), [])
  const refresh = useCallback(() => storeRef.current?.refresh() ?? Promise.resolve(), [])
  const ask = useCallback((action: string, body: Record<string, unknown> = {}) => (storeRef.current ? storeRef.current.ask(action, body) : Promise.reject(new Error(t('error.engineDown')))), [])
  return { ...snap, run, ask, refresh }
}
