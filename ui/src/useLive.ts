import { useEffect, useRef } from 'react'
import { BASE_DELAY, changed, msOf, nextDelay, tokenOf } from './live'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>

/**
 * Looks at the project every few seconds while the window can be seen and reads the view again when Git or the files
 * changed outside Repodeck (a terminal, VS Code). It does nothing while a read or a command is running, while the window is
 * hidden or minimised, and looks at once when the window is shown or focused again.
 */
export function useLive(path: string, ask: Ask, stamp: { current: string }, refresh: () => Promise<void> | void, busy: boolean, enabled: boolean) {
  const busyRef = useRef(busy)
  busyRef.current = busy
  const askRef = useRef(ask)
  askRef.current = ask
  const refreshRef = useRef(refresh)
  refreshRef.current = refresh
  useEffect(() => {
    if (!enabled || path === '') return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let failures = 0
    let delay = BASE_DELAY
    let inFlight = false
    const schedule = () => {
      if (timer) clearTimeout(timer)
      if (!stopped) timer = setTimeout(() => void tick(), delay)
    }
    const tick = async () => {
      if (stopped || inFlight) return
      if (document.visibilityState === 'hidden' || busyRef.current) { schedule(); return }
      inFlight = true
      try {
        const res = await askRef.current('git-query', { path, git: { op: 'pulse' } })
        if (stopped) return
        failures = 0
        delay = nextDelay(msOf(res), 0)
        const tok = tokenOf(res)
        if (changed(stamp.current, tok)) {
          stamp.current = tok
          await refreshRef.current()
        }
      } catch {
        failures += 1
        delay = nextDelay(0, failures)
      } finally {
        inFlight = false
        schedule()
      }
    }
    const wake = () => { if (document.visibilityState !== 'hidden') void tick() }
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('focus', wake)
    schedule()
    return () => {
      stopped = true
      if (timer) clearTimeout(timer)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('focus', wake)
    }
  }, [path, enabled, stamp])
}
