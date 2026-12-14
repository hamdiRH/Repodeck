import type { Level } from './health'

/** Notices (patch 0057): the list behind the bell. The engine keeps it; the window only shows and changes it. */
export type NoticeKind = 'info' | 'ok' | 'warn' | 'danger'
export type Notice = { id: string; kind: NoticeKind; key: string; title: string; text: string; at: number; read: boolean }
export type NoticeList = { items: Notice[]; unread: number; paused: boolean }

export const NO_NOTICES: NoticeList = { items: [], unread: 0, paused: false }
const KINDS: NoticeKind[] = ['info', 'ok', 'warn', 'danger']

/** Reads the engine answer. Anything that is not a notice list (an older engine, a test stand-in) gives an empty list. */
export function parseNotices(raw: unknown): NoticeList {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const items: Notice[] = []
  if (Array.isArray(r.notices)) {
    for (const x of r.notices) {
      if (!x || typeof x !== 'object') continue
      const n = x as Record<string, unknown>
      if (typeof n.id !== 'string' || typeof n.title !== 'string') continue
      items.push({
        id: n.id,
        kind: KINDS.includes(n.kind as NoticeKind) ? (n.kind as NoticeKind) : 'info',
        key: typeof n.key === 'string' ? n.key : '',
        title: n.title,
        text: typeof n.text === 'string' ? n.text : '',
        at: typeof n.at === 'number' ? n.at : 0,
        read: n.read === true,
      })
    }
  }
  return { items, unread: items.filter((n) => !n.read).length, paused: r.paused === true }
}

/** The screen a notice leads to when it is clicked (a hash route), or null for a notice that only informs. */
export function noticeTarget(n: Pick<Notice, 'key'>): string | null {
  if (n.key === 'behind') return '/projects'
  if (n.key.startsWith('update:')) return '/settings'
  if (n.key.startsWith('login:')) return '/accounts'
  return null
}

export type Ago = { unit: 'now' | 'min' | 'hour' | 'day'; n: number }

/** How long ago, in the units the board shows: now, minutes, hours, days. */
export function ago(at: number, now: number): Ago {
  const s = Math.max(0, Math.floor((now - at) / 1000))
  if (s < 60) return { unit: 'now', n: 0 }
  if (s < 3600) return { unit: 'min', n: Math.floor(s / 60) }
  if (s < 86400) return { unit: 'hour', n: Math.floor(s / 3600) }
  return { unit: 'day', n: Math.floor(s / 86400) }
}

export type LoginSignal = { kind: 'danger' | 'warn'; key: string } | null

/** What the window tells the engine about an account login: a problem to show, or nothing (and the old problem is removed). */
export function loginSignal(id: string, level: Level): LoginSignal {
  if (level === 'bad') return { kind: 'danger', key: `login:${id}` }
  if (level === 'warn') return { kind: 'warn', key: `login:${id}` }
  return null
}
