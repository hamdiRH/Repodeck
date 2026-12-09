import { useCallback, useEffect, useRef, useState } from 'react'
import { parsePulls, type Pulls } from './sections'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>

/** Loads the open pull requests of a project from GitHub (through the engine and the project's account). Only while `on`. */
export function usePulls(path: string, on: boolean, key: string, ask: Ask) {
  const [data, setData] = useState<Pulls | null>(null)
  const [loading, setLoading] = useState(false)
  const run = useRef(0)
  const alive = useRef(true)
  const askRef = useRef(ask)
  askRef.current = ask
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const load = useCallback(async () => {
    if (path === '') return
    const mine = ++run.current
    setLoading(true)
    try {
      const res = parsePulls(await askRef.current('git-query', { path, git: { op: 'pulls' } }))
      if (alive.current && mine === run.current) setData(res)
    } catch {
      if (alive.current && mine === run.current) setData({ pulls: [], note: 'failed' })
    } finally {
      if (alive.current && mine === run.current) setLoading(false)
    }
  }, [path])

  useEffect(() => { setData(null) }, [path])
  useEffect(() => { if (on) void load() }, [on, key, load])
  return { data, loading, reload: load }
}
