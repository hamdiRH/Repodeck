import type { UpdateState } from '../api/update'
import { t } from '../i18n'

/** Shows in the sidebar only when there is something to say. The click is the user's consent to download and restart. */
export function UpdateCard({ state, onApply }: { state: UpdateState; onApply: () => void }) {
  if (state.step !== 'available' && state.step !== 'working' && state.step !== 'error') return null
  return (
    <div className="update-card" data-testid="update-card" data-state={state.step} role="status">
      {state.step === 'available' && (
        <>
          <strong>{t('update.available')}</strong>
          <span className="muted">{t('update.availableBody', { version: state.info.latest ?? '' })}</span>
          <button type="button" className="btn-primary" data-testid="update-apply" onClick={onApply}>{t('update.apply')}</button>
        </>
      )}
      {state.step === 'working' && (
        <>
          <strong>{state.phase === 'downloading' ? t('update.downloading') : t('update.restarting')}</strong>
          <span className="muted">{state.phase === 'downloading' ? t('update.downloadingBody', { version: state.info.latest ?? '' }) : t('update.restartingBody')}</span>
        </>
      )}
      {state.step === 'error' && (
        <>
          <strong>{t('update.failed')}</strong>
          <span className="muted" data-testid="update-error">{state.message}</span>
          {state.info && <button type="button" className="btn-primary" data-testid="update-apply" onClick={onApply}>{t('update.retry')}</button>}
        </>
      )}
    </div>
  )
}
