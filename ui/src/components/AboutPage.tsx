import { useState } from 'react'
import type { NavItem } from '../nav'
import type { AppState } from '../api/state'
import type { UpdateState } from '../api/update'
import { t } from '../i18n'
import { buildInfoText, installName } from '../extensions'
import { updateLine } from '../settings'
import { PageHead } from './Page'

const RELEASES = 'https://github.com/hamdiRH/Repodeck/releases'

/** Board "About and update": what is installed, and a way to copy it for a bug report. */
export function AboutPage({ item, state, kind, update, onCheck, onApply }: { item: NavItem; state: AppState | null; kind: string | undefined; update: UpdateState; onCheck: () => void; onApply: () => void }) {
  const [note, setNote] = useState('')
  const install = installName(kind)
  const installText = t(`about.install.${install}`)
  const version = state?.version ?? ''
  const buildId = state?.buildId ?? ''
  const channel = state?.channel ?? ''
  const copy = async () => {
    try { await navigator.clipboard.writeText(buildInfoText({ version, buildId, channel, install: installText })); setNote(t('about.copied')) } catch { setNote(t('about.copyFailed')) }
  }
  const line = updateLine(update)
  const busy = update.step === 'checking' || update.step === 'working'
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
        <div className="card about-update" data-testid="about-update">
          <h2 className="set-h">{t('about.update')}</h2>
          <p className={`set-upd ${line.tone}`} data-testid="about-update-line">{t(line.key, line.params)}</p>
          <p className="muted">{t('about.update.note')}</p>
          <div className="about-actions">
            <button type="button" className="btn" data-testid="about-check" disabled={busy} onClick={onCheck}>{t('set.check')}</button>
            {line.canApply && <button type="button" className="btn-primary" data-testid="about-apply" onClick={onApply}>{t('update.apply')}</button>}
          </div>
        </div>
      </div>
    </section>
  )
}
