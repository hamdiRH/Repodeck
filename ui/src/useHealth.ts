import { useCallback, useEffect, useRef, useState } from 'react'
import type { Account } from './api/state'
import { useLoginNoticePosts } from './useNotices'
import { checkAccount, parseConnections, type Health } from './health'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
export type HealthEntry = { phase: 'checking' } | { phase: 'done'; health: Health }

/**
 * Health of each account. New accounts are checked once when they appear (login only, which is fast).
 * `check` re-checks on demand; with `ssh` it also tests the SSH key, which connects to GitHub.
 */
export function useHealth(accounts: Account[] | null, ask: Ask) {
  const [entries, setEntries] = useState<Record<string, HealthEntry>>({})
  const alive = useRef(true)
  const seen = useRef<Set<string>>(new Set())
  const askRef = useRef(ask)
  askRef.current = ask
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const check = useCallback(async (list: Account[], ssh: boolean) => {
    if (list.length === 0) return
    setEntries((e) => ({ ...e, ...Object.fromEntries(list.map((a) => [a.id, { phase: 'checking' } as HealthEntry])) }))
    let conn
    try {
      conn = parseConnections(await askRef.current('status'))
    } catch {
      conn = parseConnections(null)
    }
    // one after the other, so GitHub is not asked many times at once
    for (const a of list) {
      const health = await checkAccount(askRef.current, conn, a, { ssh })
      if (!alive.current) return
      setEntries((e) => ({ ...e, [a.id]: { phase: 'done', health } }))
    }
  }, [])

  const key = accounts ? accounts.map((a) => a.id).join(',') : ''
  useEffect(() => {
    if (!accounts) return
    const fresh = accounts.filter((a) => !seen.current.has(a.id))
    fresh.forEach((a) => seen.current.add(a.id))
    if (fresh.length > 0) void check(fresh, false)
  }, [key])

  useLoginNoticePosts(accounts, entries)
  return { entries, check }
}
