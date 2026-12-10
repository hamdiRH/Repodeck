/** Live changes: how the workspace notices that Git was used outside Repodeck. */
export const BASE_DELAY = 3000
export const MAX_DELAY = 30000

/**
 * Time until the next look. A quick answer keeps the base delay; a slow project (a huge folder) is asked less often,
 * about five times its own time, so looking never costs more than a fifth of the work of the machine. After failures it backs off.
 */
export function nextDelay(ms: number, failures: number): number {
  const own = Number.isFinite(ms) && ms > 0 ? ms * 5 : 0
  const slow = Math.max(BASE_DELAY, own)
  return Math.min(MAX_DELAY, slow * 2 ** Math.min(Math.max(0, failures), 4))
}

/** The fingerprint from the engine, or '' when the answer has none (an older engine). */
export function tokenOf(res: Record<string, unknown>): string {
  return typeof res.token === 'string' ? res.token : ''
}
export const msOf = (res: Record<string, unknown>): number => (typeof res.ms === 'number' ? res.ms : 0)

/** True when something changed since the screen last read the project. A missing fingerprint never counts. */
export const changed = (seen: string, now: string): boolean => seen !== '' && now !== '' && seen !== now
