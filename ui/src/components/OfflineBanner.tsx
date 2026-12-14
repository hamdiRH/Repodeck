import { useEffect, useState } from 'react'
import { getLocale, t } from '../i18n'
import { clock, nextOnline, type OnlineState } from '../online'
import { Ico } from './Ico'

/** "You are offline" (board: States). Local work goes on; the banner goes away by itself when the computer is back online. */
export function OfflineBanner() {
  const [st, setSt] = useState<OnlineState>(() => ({ online: typeof navigator === 'undefined' || navigator.onLine !== false, since: null }))
  useEffect(() => {
    const set = (on: boolean) => setSt((p) => nextOnline(p, on, Date.now()))
    const up = () => set(true)
    const down = () => set(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down) }
  }, [])
  if (st.online) return null
  return (
    <div className="offline-banner" role="status" data-testid="offline">
      <span className="offline-ic" aria-hidden="true"><Ico name="wifi-off" size={18} /></span>
      <div className="offline-text">
        <strong>{t('offline.title')}</strong>
        <span className="muted">{t('offline.body')}</span>
      </div>
      {st.since !== null && <span className="muted small" data-testid="offline-since">{t('offline.last', { time: clock(st.since, getLocale()) })}</span>}
      <button type="button" className="btn small" data-testid="offline-retry" onClick={() => setSt((p) => nextOnline(p, navigator.onLine !== false, Date.now()))}>{t('offline.retry')}</button>
    </div>
  )
}
