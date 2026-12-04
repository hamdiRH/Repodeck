import { useEffect, useState } from 'react'
import { discoverEngine, Engine, type EngineState } from './api/engine'
import { t } from './i18n'
import { loadBuildId, FALLBACK } from './buildId'

export type EngineStatus =
  | { kind: 'checking' }
  | { kind: 'connected'; state: EngineState; engine: Engine }
  | { kind: 'offline'; reason: string }

/** Connects to the engine once. The Build ID comes from the engine when it is there, from build.json when it is not. */
export function useEngine(): { status: EngineStatus; buildId: string } {
  const [status, setStatus] = useState<EngineStatus>({ kind: 'checking' })
  const [buildId, setBuildId] = useState(FALLBACK)

  useEffect(() => {
    let alive = true
    void (async () => {
      const { conn, reason } = await discoverEngine()
      if (conn) {
        try {
          const engine = new Engine(conn)
          const state = await engine.state()
          if (!alive) return
          setStatus({ kind: 'connected', state, engine })
          if (state.buildId) setBuildId(state.buildId)
          return
        } catch (e) {
          if (!alive) return
          setStatus({ kind: 'offline', reason: e instanceof Error ? e.message : t('error.engineDown') })
        }
      } else if (alive) {
        setStatus({ kind: 'offline', reason })
      }
      const fallback = await loadBuildId()
      if (alive) setBuildId(fallback)
    })()
    return () => { alive = false }
  }, [])

  return { status, buildId }
}
