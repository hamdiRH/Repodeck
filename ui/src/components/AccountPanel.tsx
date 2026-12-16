import type { AccountView, Mark } from '../accounts'
import { methodMarks } from '../accounts'
import type { Health } from '../health'
import { t } from '../i18n'
import { Avatar } from './Avatar'

type Props = {
  v: AccountView
  health: Health | null
  checking: boolean
  signing: boolean
  canSignIn: boolean
  onDefault: () => void
  onCheck: () => void
  onSignIn: () => void
  onRemove: () => void
}

const MARK_TEXT: Record<Mark, 'accounts.mark.ok' | 'accounts.mark.off' | 'accounts.mark.bad' | 'accounts.mark.wait'> = { ok: 'accounts.mark.ok', off: 'accounts.mark.off', bad: 'accounts.mark.bad', wait: 'accounts.mark.wait' }

/** The panel on the right of the Accounts list: the chosen account, its sign-in methods, commit identity and actions. */
export function AccountPanel({ v, health, checking, signing, canSignIn, onDefault, onCheck, onSignIn, onRemove }: Props) {
  const m = methodMarks(checking ? null : health, v.hasSsh)
  const tile = (testid: string, name: string, mark: Mark) => (
    <div className={`atile ${mark}`} data-testid={testid} data-mark={mark}>
      <strong>{name}</strong>
      <span className="muted small">{t(MARK_TEXT[mark])}</span>
    </div>
  )
  return (
    <aside className="card apanel" aria-label={t('accounts.panel')} data-testid="account-panel" data-account={v.id}>
      <div className="apanel-head">
        <Avatar username={v.username} color={v.color} initial={v.initial} />
        <div className="account-main">
          <div className="account-title">
            <strong data-testid="panel-label">{v.label}</strong>
            {v.isDefault && <span className="pill ok" data-testid="panel-default">{t('accounts.default')}</span>}
          </div>
          <span className="muted mono" data-testid="panel-user">@{v.username}</span>
        </div>
      </div>
      <h3 className="side-title">{t('accounts.panel.methods')}</h3>
      <div className="atiles">
        {tile('tile-https', t('accounts.method.https'), m.https)}
        {tile('tile-gh', t('accounts.method.gh'), m.gh)}
        {tile('tile-ssh', t('accounts.method.ssh'), m.ssh)}
      </div>
      <h3 className="side-title">{t('accounts.panel.identity')}</h3>
      <dl className="pfacts" data-testid="panel-identity">
        <div><dt>{t('accounts.panel.name')}</dt><dd data-testid="panel-name">{v.name || t('accounts.panel.none')}</dd></div>
        <div><dt>{t('accounts.panel.email')}</dt><dd data-testid="panel-email">{v.email || t('accounts.panel.none')}</dd></div>
        <div><dt>{t('accounts.panel.colour')}</dt><dd><span className="side-dot" style={v.color ? { background: v.color } : undefined} aria-hidden="true" /> <span className="muted small">{t('accounts.panel.colour.d')}</span></dd></div>
      </dl>
      <div className="atiles two">
        <div className="atile"><strong data-testid="panel-projects">{v.projects}</strong><span className="muted small">{t('accounts.panel.projects')}</span></div>
        <div className="atile"><strong data-testid="panel-ssh">{v.hasSsh ? 1 : 0}</strong><span className="muted small">{t('accounts.panel.ssh')}</span></div>
      </div>
      <div className="pactions">
        {!v.isDefault && <button type="button" className="btn-primary" data-testid="make-default-btn" aria-label={t('accounts.makeDefault.aria', { label: v.label })} onClick={onDefault}>{t('accounts.makeDefault')}</button>}
        <button type="button" className="btn" data-testid="account-check" disabled={checking} onClick={onCheck}>{t('health.check')}</button>
        {canSignIn && <button type="button" className="btn" data-testid="sign-in-again" disabled={signing} onClick={onSignIn}>{signing ? t('health.checking') : t('health.signInAgain')}</button>}
        <button type="button" className="btn" data-testid="account-remove" aria-label={t('accounts.remove.aria', { label: v.label })} onClick={onRemove}>{t('accounts.remove')}</button>
      </div>
    </aside>
  )
}
