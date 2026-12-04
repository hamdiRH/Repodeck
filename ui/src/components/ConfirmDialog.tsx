import { useEffect, useState } from 'react'

type Props = { title: string; body: string; confirm: string; cancel: string; failed: (reason: string) => string; onConfirm: () => Promise<void>; onClose: () => void }

/** A question with two buttons. The first button (cancel) has the focus, so Enter never confirms by accident. */
export function ConfirmDialog({ title, body, confirm, cancel, failed, onConfirm, onClose }: Props) {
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
    try { await onConfirm(); onClose() } catch (e) { setError(e instanceof Error ? e.message : String(e)); setBusy(false) }
  }
  return (
    <div className="modal-backdrop">
      <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-body" data-testid="confirm-dialog">
        <h2 id="confirm-title" className="modal-title">{title}</h2>
        <p id="confirm-body" className="muted">{body}</p>
        {error && <p className="bad" role="alert" data-testid="confirm-error">{failed(error)}</p>}
        <div className="modal-foot">
          <span className="spacer" />
          <button type="button" className="btn" data-testid="confirm-cancel" disabled={busy} onClick={onClose} autoFocus>{cancel}</button>
          <button type="button" className="btn-danger" data-testid="confirm-ok" disabled={busy} onClick={() => void go()}>{confirm}</button>
        </div>
      </div>
    </div>
  )
}
