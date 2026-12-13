import { useEffect, useRef, useState } from 'react'
import { t, tn } from '../i18n'
import { ago, noticeTarget, type Notice, type NoticeList } from '../notices'

type Props = {
  list: NoticeList
  onRead: (id: string) => void
  onReadAll: () => void
  onClear: () => void
  onOpen: (hash: string) => void
}

function agoText(at: number, now: number): string {
  const a = ago(at, now)
  if (a.unit === 'now') return t('notif.ago.now')
  return t(`notif.ago.${a.unit}` as 'notif.ago.min', { n: a.n })
}

/** The bell at the top right of the window, and the panel it opens (board: Tray-notifications). */
export function NoticeBell({ list, onRead, onReadAll, onClear, onOpen }: Props) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const away = (e: { target: unknown }) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    const key = (e: { key: string }) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', key) }
  }, [open])

  const pick = (n: Notice) => {
    if (!n.read) onRead(n.id)
    const to = noticeTarget(n)
    if (to) { setOpen(false); onOpen(to) }
  }
  const now = Date.now()

  return (
    <div className="bell-wrap" ref={box}>
      <button type="button" className="bell" data-testid="bell" aria-haspopup="dialog" aria-expanded={open}
        aria-label={list.unread > 0 ? tn('notif.bell', list.unread) : t('notif.title')} onClick={() => setOpen((o) => !o)}>
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9" /><path d="M10 20a2 2 0 0 0 4 0" />
        </svg>
        {list.unread > 0 && <span className="bell-badge" data-testid="bell-count">{list.unread > 9 ? '9+' : list.unread}</span>}
        {list.paused && <span className="bell-paused" data-testid="bell-paused" aria-hidden="true" />}
      </button>
      {open && (
        <div className="notif" role="dialog" aria-label={t('notif.title')} data-testid="notif-panel">
          <div className="notif-head">
            <strong>{t('notif.title')}</strong>
            {list.unread > 0 && <span className="pill info" data-testid="notif-new">{tn('notif.new', list.unread)}</span>}
            <span className="spacer" />
            <button type="button" className="link-btn" data-testid="notif-readall" disabled={list.unread === 0} onClick={onReadAll}>{t('notif.readAll')}</button>
          </div>
          {list.paused && <p className="notif-note" data-testid="notif-paused">{t('notif.paused')}</p>}
          {list.items.length === 0 ? (
            <p className="notif-empty" data-testid="notif-empty">{t('notif.empty')}</p>
          ) : (
            <ul className="notif-list">
              {list.items.map((n) => (
                <li key={n.id}>
                  <button type="button" className={`notif-item${n.read ? ' read' : ''}`} data-testid="notif-item" data-kind={n.kind} data-read={n.read} onClick={() => pick(n)}>
                    <span className={`notif-dot ${n.kind}`} aria-hidden="true" />
                    <span className="notif-body">
                      <span className="notif-t">{n.title}</span>
                      {n.text && <span className="notif-x">{n.text}</span>}
                    </span>
                    <span className="notif-when">{agoText(n.at, now)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="notif-foot">
            <button type="button" className="link-btn" data-testid="notif-settings" onClick={() => { setOpen(false); onOpen('/settings') }}>{t('notif.settings')}</button>
            <span className="spacer" />
            <button type="button" className="btn" data-testid="notif-clear" disabled={list.items.length === 0} onClick={onClear}>{t('notif.clear')}</button>
          </div>
        </div>
      )}
    </div>
  )
}
