import { useState } from 'react'
import type { NavItem } from '../nav'
import type { AppState } from '../api/state'
import { notesLine, percentOf, sizeLine, sizeMb, type UpdateState } from '../api/update'
import { t, type TextKey } from '../i18n'
import { buildInfoText, installName } from '../extensions'
import { PageHead } from './Page'

const RELEASES = 'https://github.com/hamdiRH/Repodeck/releases'

/** Board "About and update": what is installed, and a way to copy it for a bug report. */
export function AboutPage({ item, state, kind, update, onCheck, onApply, onCancel, checkedAt }: { item: NavItem; state: AppState | null; kind: string | undefined; update: UpdateState; onCheck: () => void; onApply: () => void; onCancel: () => void; checkedAt: number | null }) {
  const [note, setNote] = useState('')
  const [later, setLater] = useState(false)
  const install = installName(kind)
  const installText = t(`about.install.${install}`)
  const version = state?.version ?? ''
  const buildId = state?.buildId ?? ''
  const channel = state?.channel ?? ''
  const copy = async () => {
    try { await navigator.clipboard.writeText(buildInfoText({ version, buildId, channel, install: installText })); setNote(t('about.copied')) } catch { setNote(t('about.copyFailed')) }
  }
    return (
    <section className="page" aria-labelledby="page-title">
      <PageHead item={item} />
      <div className="about-grid">
        <div className="card about-card" data-testid="about-card">
          <div className="about-brand">
            <div className="about-logo" aria-hidden="true">R</div>
            <div><strong className="about-name">{t('app.name')}</strong><div className="muted">{t('about.tag')}</div></div>
          </div>
          <dl className="about-rows">
            <div><dt>{t('about.version')}</dt><dd className="mono" data-testid="about-version">{version || '—'}</dd></div>
            <div><dt>{t('about.build')}</dt><dd className="mono" data-testid="about-build">{buildId || '—'}</dd></div>
            <div><dt>{t('about.channel')}</dt><dd><span className="pill ok" data-testid="about-channel">{channel || '—'}</span></dd></div>
            <div><dt>{t('about.installType')}</dt><dd data-testid="about-install">{installText}</dd></div>
          </dl>
          <div className="about-actions">
            <button type="button" className="btn" data-testid="about-copy" onClick={() => void copy()}>{t('about.copy')}</button>
            <a className="btn" data-testid="about-notes" href={RELEASES} target="_blank" rel="noreferrer">{t('about.notes')}</a>
          </div>
          {note && <p className="muted" role="status" data-testid="about-note">{note}</p>}
        </div>
        <div className="card about-update" data-testid="about-update" data-step={update.step}>
          <UpdateStates update={update} version={version} checkedAt={checkedAt} later={later} onLater={() => setLater(true)} onShow={() => setLater(false)} onCheck={onCheck} onApply={onApply} onCancel={onCancel} />
        </div>
      </div>
    </section>
  )
}

type StatesProps = { update: UpdateState; version: string; checkedAt: number | null; later: boolean; onLater: () => void; onShow: () => void; onCheck: () => void; onApply: () => void; onCancel: () => void }

/** The update card of board "About and update": one card that changes with the state. */
function UpdateStates({ update, version, checkedAt, later, onLater, onShow, onCheck, onApply, onCancel }: StatesProps) {
  const time = checkedAt ? new Date(checkedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''
  const kicker = (key: TextKey) => <span className="state-kind">{t(key)}</span>
  if (update.step === 'checking') {
    return (
      <>
        {kicker('about.u.k.checking')}
        <h2 className="set-h">{t('about.u.checking')}</h2>
        <div className="scan-bar indeterminate" role="progressbar" aria-label={t('about.u.checking')} data-testid="about-bar"><i /></div>
        <p className="muted">{t('about.u.checking.body')}</p>
        <div className="about-actions"><button type="button" className="btn ghost" data-testid="about-cancel" onClick={onCancel}>{t('about.u.cancel')}</button></div>
      </>
    )
  }
  if (update.step === 'current') {
    return (
      <>
        {kicker('about.u.k.current')}
        <div className="about-title"><h2 className="set-h">{t('about.u.current')}</h2><span className="pill ok" data-testid="about-current-version">v{update.version || version}</span></div>
        {time && <p className="muted" data-testid="about-checked">{t('about.u.checked', { time })}</p>}
        <div className="about-actions"><button type="button" className="btn" data-testid="about-check" onClick={onCheck}>{t('set.check')}</button></div>
      </>
    )
  }
  if (update.step === 'available' || (update.step === 'working' && update.phase === 'installing')) {
    const info = update.info
    if (update.step === 'working') {
      return (
        <>
          {kicker('about.u.k.restart')}
          <h2 className="set-h">{t('update.restarting')}</h2>
          <p className="muted">{t('update.restartingBody')}</p>
        </>
      )
    }
    if (later) {
      return (
        <>
          <p className="muted" data-testid="about-later">{t('about.u.later', { version: info.latest ?? '' })}</p>
          <div className="about-actions"><button type="button" className="btn" data-testid="about-show" onClick={onShow}>{t('about.u.show')}</button></div>
        </>
      )
    }
    const notes = notesLine(info.notes)
    return (
      <>
        {kicker('about.u.k.available')}
        <div className="about-title"><h2 className="set-h">{t('about.u.available', { version: info.latest ?? '' })}</h2><span className="pill info">{t('about.u.new')}</span></div>
        {notes && <p className="muted" data-testid="about-notes-line">{notes}</p>}
        <div className="row about-sig">
          <span className="pill ok" data-testid="about-signed">✓ {t('about.u.signed')}</span>
          {info.asset && <span className="muted mono" data-testid="about-size">{sizeMb(info.asset.size)}</span>}
        </div>
        <div className="about-actions">
          <button type="button" className="btn ghost" data-testid="about-later-btn" onClick={onLater}>{t('about.u.laterBtn')}</button>
          <button type="button" className="btn-primary" data-testid="about-apply" onClick={onApply}>{t('about.u.download')}</button>
        </div>
      </>
    )
  }
  if (update.step === 'working') {
    const p = update.progress
    const pct = p ? percentOf(p) : 0
    return (
      <>
        {kicker('about.u.k.downloading')}
        <h2 className="set-h">{t('about.u.downloading', { version: update.info.latest ?? '' })}</h2>
        <div className={p ? 'scan-bar' : 'scan-bar indeterminate'} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} data-testid="about-bar"><i style={p ? { width: `${pct}%` } : undefined} /></div>
        <div className="scan-path"><span className="mono grow" data-testid="about-size-line">{p ? sizeLine(p) : t('about.u.starting')}</span><span className="muted" data-testid="about-percent">{p ? `${pct}%` : ''}</span></div>
        <div className="about-actions"><button type="button" className="btn ghost" data-testid="about-cancel" onClick={onCancel}>{t('about.u.cancel')}</button></div>
      </>
    )
  }
  if (update.step === 'error') {
    return (
      <div className="state-card warn about-fail" role="alert" data-testid="about-fail">
        <span className="state-mark" aria-hidden="true">!</span>
        <div className="state-body">
          <strong className="state-title">{t('about.u.failed')}</strong>
          <p className="muted" data-testid="about-fail-text">{update.message}</p>
          <div className="row state-actions">
            {update.info && <button type="button" className="btn" data-testid="about-retry" onClick={onApply}>{t('update.retry')}</button>}
            <a className="btn" data-testid="about-release" href={RELEASES} target="_blank" rel="noreferrer">{t('about.u.release')}</a>
          </div>
        </div>
      </div>
    )
  }
  const off = update.step === 'off'
  return (
    <>
      <h2 className="set-h">{t('about.update')}</h2>
      <p className="muted" data-testid="about-update-line">{off ? update.reason : t('set.upd.idle')}</p>
      <p className="muted">{t('about.update.note')}</p>
      <div className="about-actions"><button type="button" className="btn" data-testid="about-check" onClick={onCheck}>{t('set.check')}</button></div>
    </>
  )
}
