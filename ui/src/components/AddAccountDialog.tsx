import { useEffect, useRef, useState } from 'react'
import { t } from '../i18n'
import { METHODS, START, canLeaveStep1, canLeaveStep2, draftBody, edit, usernameError, usesSsh, type Draft } from '../addAccount'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
type Props = { existing: string[]; ask: Ask; onClose: () => void }
type Work = { kind: 'idle' } | { kind: 'busy'; what: string } | { kind: 'failed'; reason: string }

const reasonOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** Add account, steps 1 and 2: choose how to sign in, then sign in. Steps 3 and 4 come in the next patch. */
export function AddAccountDialog({ existing, ask, onClose }: Props) {
  const [d, setD] = useState<Draft>(START)
  const [work, setWork] = useState<Work>({ kind: 'idle' })
  const [copied, setCopied] = useState(false)
  const [touched, setTouched] = useState(false)
  const first = useRef<HTMLInputElement | null>(null)

  useEffect(() => { first.current?.focus() }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const busy = work.kind === 'busy'
  const err = usernameError(d.username, existing)

  /** Runs one engine step. `then` receives the answer and returns the next draft. */
  const step = async (what: string, action: string, then: (res: Record<string, unknown>) => Draft) => {
    setWork({ kind: 'busy', what })
    try {
      const res = await ask(action, draftBody(d))
      setD(then(res))
      setWork({ kind: 'idle' })
    } catch (e) {
      setWork({ kind: 'failed', reason: reasonOf(e) })
    }
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(d.publicKey); setCopied(true) } catch { setCopied(false) }
  }

  return (
    <div className="modal-backdrop" data-testid="add-dialog-backdrop">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="add-title" data-testid="add-dialog" data-step={d.step}>
        <div className="modal-head">
          <h2 id="add-title">{t('add.title')}</h2>
          <span className="muted" data-testid="add-step">{t('add.step', { n: d.step })}</span>
        </div>

        {d.step === 1 && (
          <div className="modal-body">
            <label className="field">
              <span>{t('add.user.label')}</span>
              <input ref={first} data-testid="add-user" value={d.username} autoComplete="off" spellCheck={false}
                aria-invalid={touched && err !== null} aria-describedby="add-user-hint"
                onChange={(e: { target: { value: string } }) => { setD(edit(d, { username: e.target.value })); setTouched(true) }} />
              <small id="add-user-hint" className={touched && err ? 'bad' : 'muted'} data-testid="add-user-hint">{touched && err ? t(err) : t('add.user.hint')}</small>
            </label>
            <fieldset className="methods">
              <legend>{t('add.method.legend')}</legend>
              {METHODS.map((m) => (
                <label key={m.id} className={d.method === m.id ? 'method on' : 'method'}>
                  <input type="radio" name="method" value={m.id} checked={d.method === m.id} data-testid={`method-${m.id}`} onChange={() => setD(edit(d, { method: m.id }))} />
                  <span><strong>{t(m.title)}</strong><small className="muted">{t(m.body)}</small></span>
                </label>
              ))}
            </fieldset>
          </div>
        )}

        {d.step === 2 && (
          <div className="modal-body" data-testid="signin" data-method={d.method ?? ''}>
            <p><strong>{t('add.signin.title', { user: d.username.trim() })}</strong></p>

            {d.method === 'browser' && (
              <>
                <div className="row">
                  <button type="button" className="btn" data-testid="signin-browser" disabled={busy} onClick={() => void step('login', 'login', (r) => { void r; return d })}>{t('add.signin.browser')}</button>
                  <button type="button" className="btn" data-testid="signin-check" disabled={busy} onClick={() => void step('verify', 'verify', () => ({ ...d, signedIn: true }))}>{t('add.signin.check')}</button>
                </div>
                {work.kind === 'busy' && work.what === 'login' && <p className="muted" data-testid="signin-wait">{t('add.signin.browser.wait', { user: d.username.trim() })}</p>}
              </>
            )}

            {d.method === 'gh' && (
              <>
                <p className="muted">{t('add.signin.gh.body', { user: d.username.trim() })}</p>
                <div className="row">
                  <button type="button" className="btn" data-testid="signin-gh" disabled={busy} onClick={() => void step('gh', 'gh-login', () => d)}>{t('add.signin.gh')}</button>
                  <button type="button" className="btn" data-testid="signin-gh-done" disabled={busy} onClick={() => setD({ ...d, signedIn: true })}>{t('add.signin.gh.done')}</button>
                </div>
              </>
            )}

            {d.method === 'ssh-new' && (
              <>
                {d.publicKey === '' && (
                  <div className="row"><button type="button" className="btn" data-testid="signin-keygen" disabled={busy} onClick={() => void step('keygen', 'keygen', (r) => ({ ...d, sshKey: String(r.sshKey ?? ''), publicKey: String(r.publicKey ?? '') }))}>{t('add.signin.ssh.make')}</button></div>
                )}
                {d.publicKey !== '' && (
                  <>
                    <p className="muted">{t('add.signin.ssh.public')}</p>
                    <textarea readOnly className="mono keybox" data-testid="public-key" value={d.publicKey} rows={3} />
                    <div className="row">
                      <button type="button" className="btn" data-testid="copy-key" onClick={() => void copy()}>{copied ? t('add.signin.ssh.copied') : t('add.signin.ssh.copy')}</button>
                      <button type="button" className="btn" data-testid="signin-test-ssh" disabled={busy} onClick={() => void step('test', 'test-ssh', () => ({ ...d, signedIn: true }))}>{t('add.signin.ssh.test')}</button>
                    </div>
                  </>
                )}
              </>
            )}

            {d.method === 'ssh-existing' && (
              <>
                <label className="field">
                  <span>{t('add.signin.ssh.path')}</span>
                  <input data-testid="ssh-path" value={d.sshKey} autoComplete="off" spellCheck={false} onChange={(e: { target: { value: string } }) => setD(edit(d, { sshKey: e.target.value }))} />
                  <small className="muted">{t('add.signin.ssh.pathHint')}</small>
                </label>
                <div className="row"><button type="button" className="btn" data-testid="signin-test-ssh" disabled={busy || d.sshKey.trim() === ''} onClick={() => void step('test', 'test-ssh', () => ({ ...d, signedIn: true }))}>{t('add.signin.ssh.test')}</button></div>
              </>
            )}

            {busy && work.what !== 'login' && <p className="muted" data-testid="signin-busy">{work.what === 'verify' ? t('add.signin.checking') : t('add.signin.working')}</p>}
            {work.kind === 'failed' && <p className="bad" role="alert" data-testid="signin-error">{t('add.signin.failed', { reason: work.reason })}</p>}
            {d.signedIn && <p className="good" role="status" data-testid="signin-ok">{usesSsh(d.method) ? t('add.signin.ssh.ok', { user: d.username.trim() }) : t('add.signin.ok', { user: d.username.trim() })}</p>}
          </div>
        )}

        {d.step === 3 && (
          <div className="modal-body" data-testid="next-step-note">
            <p><strong>{t('add.next.title')}</strong></p>
            <p className="muted">{t('add.next.body')}</p>
          </div>
        )}

        <div className="modal-foot">
          {d.step > 1 && <button type="button" className="btn" data-testid="add-back" disabled={busy} onClick={() => { setWork({ kind: 'idle' }); setD({ ...d, step: (d.step - 1) as Draft['step'] }) }}>{t('add.back')}</button>}
          <span className="spacer" />
          <button type="button" className="btn" data-testid="add-cancel" onClick={onClose}>{d.step === 3 ? t('add.close') : t('add.cancel')}</button>
          {d.step === 1 && <button type="button" className="btn-primary" data-testid="add-continue" disabled={!canLeaveStep1(d, existing)} onClick={() => { setWork({ kind: 'idle' }); setD({ ...d, step: 2 }) }}>{t('add.continue')}</button>}
          {d.step === 2 && <button type="button" className="btn-primary" data-testid="add-continue" disabled={!canLeaveStep2(d) || busy} onClick={() => setD({ ...d, step: 3 })}>{t('add.continue')}</button>}
        </div>
      </div>
    </div>
  )
}
