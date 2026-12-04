import { useCallback, useEffect, useRef, useState } from 'react'
import { parseGitStatuses, type GitInfo } from './projects'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>

/**
 * The Git status of every project. It reads when the list of projects changes and when asked.
 * Reading never changes a project. Until the answer comes, `git` is empty and rows say "Checking".
 */
export function useGitStatus(paths: string[] | null, ask: Ask) {
  const [git, setGit] = useState<Record<string, GitInfo>>({})
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const alive = useRef(true)
  const askRef = useRef(ask)
  askRef.current = ask
  const run = useRef(0)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const refresh = useCallback(async () => {
    const mine = ++run.current
    setLoading(true)
    setError('')
    try {
      const res = parseGitStatuses(await askRef.current('git-status'))
      if (alive.current && mine === run.current) setGit(res)
    } catch (e) {
      if (alive.current && mine === run.current) setError(e instanceof Error ? e.message : String(e))
    } finally {
      if (alive.current && mine === run.current) setLoading(false)
    }
  }, [])

  const key = paths ? paths.join('\n') : ''
  useEffect(() => { if (paths && paths.length > 0) void refresh() }, [key])

  return { git, loading, error, refresh }
}
