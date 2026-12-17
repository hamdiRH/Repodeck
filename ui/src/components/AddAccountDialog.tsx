import { useEffect, useRef, useState } from 'react'
import { startFolder } from '../browse'
import { t } from '../i18n'
import { Avatar } from './Avatar'
import { BrowseButton } from './BrowseDialog'
import { parseDashInfo } from '../dashboard'
import { COLORS, METHODS, START, STEP_TITLES, canLeaveStep1, canLeaveStep2, canLeaveStep3, draftBody, edit, identityError, isNoReply, readyLines, recommendedMethod, usernameError, usesSsh, type Draft } from '../addAccount'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
type Props = { existing: string[]; ask: Ask; save: (d: Draft) => Promise<void>; onClose: () => void; onScan?: () => void }
type Work = { kind: 'idle' } | { kind: 'busy'; what: string } | { kind: 'failed'; reason: string }

const reasonOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** Add account: 1 how to sign in, 2 sign in, 3 colour and commit identity, 4 check, default and save. Nothing is stored before the end. */
export function AddAccountDialog({ existing, ask, save, onClose, onScan }: Props) {
  const [d, setD] = useState<Draft>({ ...START, makeDefault: existing.length === 0 })
  const [work, setWork] = useState<Work>({ kind: 'idle' })
  const [copied, setCopied] = useState(false)
  const [touched, setTouched] = useState(false)
  const [touched3, setTouched3] = useState(false)
  const [ready, setReady] = useState(false)
  const [ghInstalled, setGhInstalled] = useState(false)
  const first = useRef<HTMLInputElement | null>(null)

  useEffect(() => { first.current?.focus() }, [d.step])
  useEffect(() => {
    let alive = true
    ask('dashboard-info').then((r) => { if (alive) setGhInstalled(parseDashInfo(r).tools.some((x) => x.id === 'gh' && x.ok)) }).catch(() => undefined)
    return () => { alive = false }
  }, [])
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
  const noReply = async () => {
    setWork({ kind: 'busy', what: 'no-reply' })
    try {
      const res = await ask('no-reply', { id: d.username.trim() })
      setD({ ...d, email: String(res.email ?? '') })
      setWork({ kind: 'idle' })
    } catch (e) {
      setWork({ kind: 'failed', reason: reasonOf(e) })
    }
  }
  const saveIt = async () => {
    setWork({ kind: 'busy', what: 'save' })
    try {
      await save(d)
      setWork({ kind: 'idle' })
      setReady(true)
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
        {ready ? (
          <div className="modal-head add-head">
            <div className="add-check" aria-hidden="true">✓</div>
            <h2 id="add-title" data-testid="add-ready-title">{t('add.ready.title', { user: d.username.trim() })}</h2>
          </div>
        ) : (
          <div className="modal-head add-head">
            <span className="add-stepline" data-testid="add-step">{t('add.step', { n: d.step })}</span>
            <h2 id="add-title">{t(STEP_TITLES[d.step])}</h2>
          </div>
        )}
        {ready && (
          <div className="modal-body" data-testid="add-ready">
            <ul className="ready-list">
              {readyLines(d).map((l) => <li key={l.key} className={l.ok ? 'ok' : 'warn'}><i aria-hidden="true">{l.ok ? '✓' : '!'}</i>{t(l.key)}</li>)}
            </ul>
          </div>
        )}

        {!ready && d.step === 1 && (
          <div className="modal-body">
            <label className="field">
              <span>{t('add.user.label')}</span>
              <input ref={first} data-testid="add-user" value={d.username} autoComplete="off" spellCheck={false}
                aria-invalid={touched && err !== null} aria-describedby="add-user-hint"
                onChange={(e: { target: { value: string } }) => { setD(edit(d, { username: e.target.value })); setTouched(true) }} />
              <small id="add-user-hint" className={touched && err ? 'bad' : 'muted'} data-testid="add-user-hint">{touched && err ? t(err) : t('add.user.hint')}</small>
            </label>
            <fieldset className="methods">
              <legend className="sr-only">{t('add.method.legend')}</legend>
              {METHODS.map((m) => (
                <label key={m.id} className={d.method === m.id ? 'method on' : 'method'} data-recommended={m.id === recommendedMethod(ghInstalled)}>
                  <input type="radio" name="method" value={m.id} checked={d.method === m.id} data-testid={`method-${m.id}`} onChange={() => setD(edit(d, { method: m.id }))} />
                  <span><strong>{t(m.title)}{m.id === recommendedMethod(ghInstalled) && <em className="pill ok small" data-testid="method-recommended">{t('add.recommended')}</em>}</strong><small className="muted">{t(m.body)}</small></span>
                </label>
              ))}
            </fieldset>
          </div>
        )}

        {!ready && d.step === 2 && (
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
                  <div className="row">
                    <input className="grow" data-testid="ssh-path" value={d.sshKey} autoComplete="off" spellCheck={false} onChange={(e: { target: { value: string } }) => setD(edit(d, { sshKey: e.target.value }))} />
                    <BrowseButton mode="file" start={startFolder(d.sshKey, 'file')} ask={ask} testid="ssh-browse" label={t('add.signin.ssh.browse.aria')} onPick={(p) => setD(edit(d, { sshKey: p }))} />
                  </div>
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

        {!ready && d.step === 3 && (
          <div className="modal-body" data-testid="identity">
            <p className="sr-only">{t('add.id.title')}</p>
            <fieldset className="swatches">
              <legend>{t('add.color.legend')}</legend>
              {COLORS.map((c, i) => (
                <label key={c} className={d.color === c ? 'swatch on' : 'swatch'} style={{ background: c }}>
                  <input type="radio" name="color" value={c} checked={d.color === c} data-testid={`color-${i}`} aria-label={t('add.color.option', { n: i + 1 })} onChange={() => setD({ ...d, color: c })} />
                </label>
              ))}
            </fieldset>
            <label className="field">
              <span>{t('add.label.label')}</span>
              <input data-testid="add-label" value={d.label} placeholder={d.username.trim()} autoComplete="off" onChange={(e: { target: { value: string } }) => setD({ ...d, label: e.target.value })} />
              <small className="muted">{t('add.label.hint')}</small>
            </label>
            <label className="field">
              <span>{t('add.name.label')}</span>
              <input ref={first} data-testid="add-name" value={d.name} autoComplete="off" onChange={(e: { target: { value: string } }) => setD({ ...d, name: e.target.value })} />
              <small className="muted">{t('add.name.hint')}</small>
            </label>
            <label className="field">
              <span>{t('add.email.label')}</span>
              <input data-testid="add-email" value={d.email} autoComplete="off" spellCheck={false} onChange={(e: { target: { value: string } }) => setD({ ...d, email: e.target.value })} />
              <small className="muted">{t('add.email.noReplyHint')}</small>
            </label>
            <label className="check">
              <input type="checkbox" data-testid="no-reply" checked={isNoReply(d.email)} disabled={busy}
                onChange={(e: { target: { checked: boolean } }) => { if (e.target.checked) void noReply(); else if (isNoReply(d.email)) setD({ ...d, email: '' }) }} />
              <span>{t('add.email.noReply')}</span>
            </label>
            <label className="check">
              <input type="checkbox" data-testid="make-default" checked={d.makeDefault} onChange={(e: { target: { checked: boolean } }) => setD({ ...d, makeDefault: e.target.checked })} />
              <span><strong>{t('add.default.label')}</strong><small className="muted">{t('add.default.hint')}</small></span>
            </label>
            {busy && work.what === 'no-reply' && <p className="muted" data-testid="signin-busy">{t('add.email.looking')}</p>}
            {work.kind === 'failed' && <p className="bad" role="alert" data-testid="signin-error">{t('add.email.lookFailed', { reason: work.reason })}</p>}
            {touched3 && identityError(d) && <p className="bad" role="alert" data-testid="identity-error">{t(identityError(d)!)}</p>}
          </div>
        )}

        {!ready && d.step === 4 && (
          <div className="modal-body" data-testid="review">
            <p className="muted">{t('add.review.title')}</p>
            <div className="card review">
              <Avatar username={d.username.trim()} color={d.color} initial={(Array.from(d.label.trim() || d.username.trim())[0] ?? '?').toUpperCase()} />
              <div className="account-main">
                <strong data-testid="review-label">{d.label.trim() || d.username.trim()}</strong>
                <span className="muted mono">@{d.username.trim()}</span>
                <span className="muted" data-testid="review-method">{t('add.review.method', { method: t(METHODS.find((m) => m.id === d.method)!.title) })}</span>
                <span className="muted" data-testid="review-identity">{t('add.review.identity', { name: d.name.trim(), email: d.email.trim() })}</span>
              </div>
            </div>
            <p className="muted" data-testid="review-default">{t(d.makeDefault ? 'add.review.defaultYes' : 'add.review.defaultNo')}</p>
            {work.kind === 'failed' && <p className="bad" role="alert" data-testid="save-error">{t('add.saveFailed', { reason: work.reason })}</p>}
          </div>
        )}

        {ready && (
          <div className="modal-foot">
            <span className="spacer" />
            <button type="button" className="btn" data-testid="add-finish" onClick={onClose}>{t('add.finish')}</button>
            {onScan && <button type="button" className="btn-primary" data-testid="add-scan" onClick={onScan}>{t('add.scan')}</button>}
          </div>
        )}
        {!ready && <div className="modal-foot">
          {d.step > 1 && <button type="button" className="btn" data-testid="add-back" disabled={busy} onClick={() => { setWork({ kind: 'idle' }); setD({ ...d, step: (d.step - 1) as Draft['step'] }) }}>{t('add.back')}</button>}
          <span className="spacer" />
          <button type="button" className="btn" data-testid="add-cancel" disabled={busy && d.step === 4} onClick={onClose}>{t('add.cancel')}</button>
          {d.step === 1 && <button type="button" className="btn-primary" data-testid="add-continue" disabled={!canLeaveStep1(d, existing)} onClick={() => { setWork({ kind: 'idle' }); setD({ ...d, step: 2 }) }}>{t('add.continue')}</button>}
          {d.step === 2 && <button type="button" className="btn-primary" data-testid="add-continue" disabled={!canLeaveStep2(d) || busy} onClick={() => { setWork({ kind: 'idle' }); setD({ ...d, step: 3 }) }}>{t('add.continue')}</button>}
          {d.step === 3 && <button type="button" className="btn-primary" data-testid="add-continue" disabled={busy} onClick={() => { setTouched3(true); if (canLeaveStep3(d)) { setWork({ kind: 'idle' }); setD({ ...d, step: 4 }) } }}>{t('add.continue')}</button>}
          {d.step === 4 && <button type="button" className="btn-primary" data-testid="add-save" disabled={busy} onClick={() => void saveIt()}>{busy ? t('add.saving') : t('add.save')}</button>}
        </div>}
      </div>
    </div>
  )
}
