import { useState } from 'react'
import { t } from '../i18n'
import type { TextKey } from '../i18n'
import type { Outcome } from '../recover'

type Props = { title: string; body: string; label: string; go: string; problem: (name: string) => TextKey | ''; onGo: (name: string) => Promise<Outcome>; onDone: (o: Outcome) => void; onClose: () => void }

/** Asks for one name (a new branch or tag) and shows the problem live. */
export function NameDialog({ title, body, label, go, problem, onGo, onDone, onClose }: Props) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [fail, setFail] = useState('')
  const why = problem(name)
  const submit = async () => {
    if (why !== '' || busy) return
    setBusy(true)
    setFail('')
    const o = await onGo(name)
    setBusy(false)
    if (o.ok) onDone(o)
    else setFail(o.problem ? [o.problem.title, o.problem.help].filter((x) => x !== '').join(' ') : o.reason)
  }
  return (
    <div className="modal-backdrop">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="name-title" data-testid="name-dialog" onKeyDown={(e: { key: string }) => { if (e.key === 'Escape' && !busy) onClose() }}>
        <h2 id="name-title" className="modal-title">{title}</h2>
        <p className="muted">{body}</p>
        <label htmlFor="name-input" className="field-label">{label}</label>
        <input id="name-input" className="ws-input mono" data-testid="name-input" value={name} disabled={busy} autoFocus autoComplete="off" spellCheck={false}
          onChange={(e: { target: { value: string } }) => { setName(e.target.value); setFail('') }}
          onKeyDown={(e: { key: string }) => { if (e.key === 'Enter') void submit() }} />
        {name !== '' && why !== '' && <small className="warn" data-testid="name-why">{t(why)}</small>}
        {fail !== '' && <p className="bad" role="alert" data-testid="name-fail">{t('branch.failed', { reason: fail })}</p>}
        <div className="modal-foot">
          <span className="spacer" />
          <button type="button" className="btn" data-testid="name-cancel" disabled={busy} onClick={onClose}>{t('branch.cancel')}</button>
          <button type="button" className="btn-primary" data-testid="name-go" disabled={busy || why !== ''} onClick={() => void submit()}>{busy ? t('commit.working') : go}</button>
        </div>
      </div>
    </div>
  )
}
