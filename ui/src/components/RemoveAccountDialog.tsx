import { useEffect, useState } from 'react'
import { t } from '../i18n'

type Props = { label: string; remove: () => Promise<void>; onClose: () => void }

/** Asks before removing an account. Removing never signs out of Windows and never touches projects or files. */
export function RemoveAccountDialog({ label, remove, onClose }: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, busy])
  const go = async () => {
    setBusy(true)
    setError('')
    try {
      await remove()
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }
  return (
    <div className="modal-backdrop">
      <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="remove-title" aria-describedby="remove-body" data-testid="remove-dialog">
        <h2 id="remove-title" className="modal-title">{t('remove.title', { label })}</h2>
        <p id="remove-body" className="muted">{t('remove.body')}</p>
        {error && <p className="bad" role="alert" data-testid="remove-error">{t('remove.failed', { reason: error })}</p>}
        <div className="modal-foot">
          <span className="spacer" />
          <button type="button" className="btn" data-testid="remove-cancel" disabled={busy} onClick={onClose} autoFocus>{t('remove.cancel')}</button>
          <button type="button" className="btn-danger" data-testid="remove-confirm" disabled={busy} onClick={() => void go()}>{t('remove.confirm')}</button>
        </div>
      </div>
    </div>
  )
}
