import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { Account } from './api/state'
import { t } from './i18n'
import type { HealthEntry } from './useHealth'
import { loginSignal, NO_NOTICES, parseNotices, type NoticeList } from './notices'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
export const NOTICE_POLL_MS = 30_000

/** The list behind the bell: read now, then every 30 seconds and when the window gets focus. A failed read keeps the old list. */
export function useNotices(ask: Ask | null) {
  const [list, setList] = useState<NoticeList>(NO_NOTICES)
  const alive = useRef(true)
  const askRef = useRef(ask)
  askRef.current = ask

  const call = useCallback(async (action: string, body: Record<string, unknown> = {}) => {
    const a = askRef.current
    if (!a) return
    try {
      const next = parseNotices(await a(action, body))
      if (alive.current) setList(next)
    } catch { /* keeps the old list */ }
  }, [])

  const connected = ask !== null
  useEffect(() => {
    alive.current = true
    if (!connected) return () => { alive.current = false }
    void call('notices')
    const timer = window.setInterval(() => void call('notices'), NOTICE_POLL_MS)
    const onFocus = () => void call('notices')
    window.addEventListener('focus', onFocus)
    return () => { alive.current = false; window.clearInterval(timer); window.removeEventListener('focus', onFocus) }
  }, [connected, call])

  return {
    list,
    reload: useCallback(() => call('notices'), [call]),
    read: useCallback((id: string) => call('notices-read', { id }), [call]),
    readAll: useCallback(() => call('notices-read', { all: true }), [call]),
    clear: useCallback(() => call('notices-clear'), [call]),
    pause: useCallback((on: boolean) => call('notices-pause', { all: on }), [call]),
    post: call,
  }
}

/** How a screen reports to the notice list. App provides it; without it (a test of one screen) nothing is sent. */
export const NoticePost = createContext<(action: string, body?: Record<string, unknown>) => Promise<void>>(() => Promise.resolve())

/**
 * Tells the notice list about accounts whose login needs attention, and removes the notice when the login works again.
 * It reuses the login check the screens already run (no extra calls). Only the account name is sent, never a token.
 */
export function useLoginNoticePosts(accounts: Account[] | null, entries: Record<string, HealthEntry>) {
  const post = useContext(NoticePost)
  const sent = useRef<Record<string, string>>({})
  const postRef = useRef(post)
  postRef.current = post
  useEffect(() => {
    if (!accounts) return
    for (const a of accounts) {
      const e = entries[a.id]
      if (!e || e.phase !== 'done') continue
      const sig = loginSignal(a.id, e.health.level)
      const now = sig ? `${sig.kind}:${a.label}` : 'ok'
      if (sent.current[a.id] === now) continue
      sent.current[a.id] = now
      if (sig) {
        void postRef.current('notice-add', {
          kind: sig.kind, key: sig.key,
          title: t(sig.kind === 'danger' ? 'notif.login.bad' : 'notif.login.warn'),
          text: t('notif.login.text', { name: a.label }),
        })
      } else {
        void postRef.current('notice-resolve', { key: `login:${a.id}` })
      }
    }
  }, [entries, accounts])
}
