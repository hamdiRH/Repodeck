import { useCallback, useEffect, useRef, useState } from 'react'
import { parseWorkspace, type Loaded } from './workspace'
import { tokenOf } from './live'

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
  const stamp = useRef('') // the fingerprint of the project taken just before the last read; Live compares against it
  const [limit, setLimit] = useState(300)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const refresh = useCallback(async () => {
    if (path === '') return
    const mine = ++run.current
    setLoading(true)
    setError('')
    try {
      try { stamp.current = tokenOf(await askRef.current('git-query', { path, git: { op: 'pulse' } })) } catch { stamp.current = '' }
      const res = parseWorkspace(await askRef.current('git-view', { path, git: { limit } }))
      if (alive.current && mine === run.current) setLoaded(res)
    } catch (e) {
      if (alive.current && mine === run.current) setError(e instanceof Error ? e.message : String(e))
    } finally {
      if (alive.current && mine === run.current) setLoading(false)
    }
  }, [path, limit])

  // a new project starts from the first page again; a bigger limit keeps what is shown while it loads
  useEffect(() => { setLimit(300); setLoaded(null) }, [path])
  useEffect(() => { void refresh() }, [refresh])
  const loadMore = useCallback(() => setLimit((n) => Math.min(n + 500, 5000)), [])
  return { loaded, loading, error, refresh, loadMore, limit, stamp }
}
