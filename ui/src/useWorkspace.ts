import { useCallback, useEffect, useRef, useState } from 'react'
import { parseWorkspace, type Loaded } from './workspace'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>

/** Loads the Git view of one project. Reading never changes the project. A newer request wins over an older one. */
export function useWorkspace(path: string, ask: Ask) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const alive = useRef(true)
  const askRef = useRef(ask)
  askRef.current = ask
  const run = useRef(0)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const refresh = useCallback(async () => {
    if (path === '') return
    const mine = ++run.current
    setLoading(true)
    setError('')
    try {
      const res = parseWorkspace(await askRef.current('git-view', { path, git: { limit: 300 } }))
      if (alive.current && mine === run.current) setLoaded(res)
    } catch (e) {
      if (alive.current && mine === run.current) setError(e instanceof Error ? e.message : String(e))
    } finally {
      if (alive.current && mine === run.current) setLoading(false)
    }
  }, [path])

  useEffect(() => { setLoaded(null); void refresh() }, [refresh])
  return { loaded, loading, error, refresh }
}
