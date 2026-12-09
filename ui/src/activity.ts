/** The activity log: every Git command Repodeck ran for the user, with how it ended. */
export type ActivityStatus = 'running' | 'ok' | 'failed' | 'stopped'
export type Entry = { id: number; command: string; started: string; ms: number; status: ActivityStatus; bytes: number }

const STATUSES: readonly string[] = ['running', 'ok', 'failed', 'stopped']

/** Reads the engine's answer. Anything odd is dropped, so a bad answer never breaks the screen. */
export function parseActivity(raw: unknown): Entry[] {
  const list = raw && typeof raw === 'object' ? (raw as Record<string, unknown>).activity : null
  if (!Array.isArray(list)) return []
  const out: Entry[] = []
  for (const x of list) {
    if (!x || typeof x !== 'object') continue
    const r = x as Record<string, unknown>
    if (typeof r.id !== 'number' || typeof r.command !== 'string' || typeof r.status !== 'string' || !STATUSES.includes(r.status)) continue
    out.push({ id: r.id, command: r.command, started: typeof r.started === 'string' ? r.started : '', ms: typeof r.ms === 'number' && r.ms >= 0 ? r.ms : 0, status: r.status as ActivityStatus, bytes: typeof r.bytes === 'number' && r.bytes >= 0 ? r.bytes : 0 })
  }
  return out
}

/** The newest command comes first. */
export const newestFirst = (list: Entry[]): Entry[] => [...list].sort((a, b) => b.id - a.id)

export const countOf = (list: Entry[], status: ActivityStatus): number => list.filter((e) => e.status === status).length

/** How soon to ask again: quickly while something runs. */
export const activityDelay = (list: Entry[]): number => (list.some((e) => e.status === 'running') ? 500 : 2000)

/** 850 ms, 2.4 s, 1 min 5 s. */
export function durationText(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`
  if (ms < 10_000) return `${(ms / 1000).toFixed(1)} s`
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s} s`
  return `${Math.floor(s / 60)} min ${s % 60} s`
}

/** One command with its text, for Copy. */
export const entryText = (e: Entry, output: string): string => `$ ${e.command}  [${e.status}, ${durationText(e.ms)}]\n${output === '' ? '' : output + '\n'}`

/** Which commands need their text fetched: the open ones that are running or whose size changed since the last look. */
export function needOutput(open: number[], list: Entry[], seen: Record<number, number>): number[] {
  const byId = new Map(list.map((e) => [e.id, e]))
  return open.filter((id) => {
    const e = byId.get(id)
    return e !== undefined && (e.status === 'running' || seen[id] !== e.bytes)
  })
}
