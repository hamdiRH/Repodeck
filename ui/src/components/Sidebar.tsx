import { Mark, WORDMARK } from './Mark'
import { NAV, type PageId } from '../nav'
import type { Theme } from '../theme'
import type { EngineStatus } from '../useEngine'
import type { UpdateState } from '../api/update'
import { t } from '../i18n'
import { UpdateCard } from './UpdateCard'
import { themeIcon, type SideState } from '../sidebar'
import type { Account } from '../api/state'
import { Avatar } from './Avatar'
import { initialOf } from '../graph'

type Props = { page: PageId; onNavigate: (id: PageId) => void; theme: Theme; onToggleTheme: () => void; engine: EngineStatus; account: Account | null; update: UpdateState; onUpdate: () => void; side: SideState; onToggleSide: () => void }

export function Sidebar({ page, onNavigate, theme, onToggleTheme, engine, account, update, onUpdate, side, onToggleSide }: Props) {
  const closed = side === 'closed'
  const engineText = engine.kind === 'connected' ? t('engine.connected') : engine.kind === 'checking' ? t('engine.checking') : t('engine.offline')
  const themeName = theme === 'light' ? t('theme.toDark') : t('theme.toLight')
  const sideName = closed ? t('sidebar.open') : t('sidebar.close')
  return (
    <aside className={closed ? 'sidebar closed' : 'sidebar'} data-side={side} data-testid="sidebar">
      <div className="brand">
        <Mark size={28} />
        {!closed && <span className="wordmark">{WORDMARK[0]}<span>{WORDMARK[1]}</span></span>}
        <button type="button" className="icon-btn side-toggle" data-testid="sidebar-toggle" aria-expanded={!closed} aria-label={sideName} title={sideName} onClick={onToggleSide}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={closed ? 'M9 6l6 6-6 6' : 'M15 6l-6 6 6 6'} /></svg>
        </button>
      </div>
      <nav aria-label={t('nav.main')}>
        {NAV.map((n) => (
          <button
            key={n.id}
            type="button"
            className={n.id === page ? 'nav on' : 'nav'}
            aria-current={n.id === page ? 'page' : undefined}
            aria-label={t(n.label)}
            title={closed ? t(n.label) : undefined}
            onClick={() => onNavigate(n.id)}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={n.icon} />
            </svg>
            {!closed && <span className="nav-label">{t(n.label)}</span>}
          </button>
        ))}
      </nav>
      <span className="spacer" />
      {closed ? (update.step === 'available' && <span className="update-dot" data-testid="update-dot" role="status" aria-label={t('update.available')} title={t('update.available')} />) : <UpdateCard state={update} onApply={onUpdate} />}
      <div className="engine-row" data-testid="engine-status" data-state={engine.kind} title={engine.kind === 'offline' ? engine.reason : closed ? engineText : undefined}>
        <span className={`dot ${engine.kind}`} aria-hidden="true" />
        {closed ? <span className="sr-only">{engineText}</span> : engineText}
      </div>
      <div className="theme-row">
        {!closed && <span>{t('theme.label')}</span>}
        <button type="button" className={closed ? 'icon-btn theme-toggle' : 'theme-toggle pilled'} data-testid="theme-toggle" role="switch" aria-checked={theme === 'light'} aria-label={t('theme.lightAria')} title={themeName} onClick={onToggleTheme}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={themeIcon(theme)} /></svg>
          {!closed && <span className="theme-pill" data-testid="theme-name">{theme === 'light' ? t('theme.light') : t('theme.dark')}</span>}
        </button>
      </div>
      {account && (
        <div className="side-account" data-testid="side-account" data-account={account.id} title={t('side.account', { name: account.label || account.username })}>
          <Avatar username={account.username} color={account.color} initial={initialOf(account.label || account.username)} />
          {!closed && <span className="side-account-text"><strong data-testid="side-account-name">{account.label || account.username}</strong>{account.username && account.username !== account.label && <small className="muted mono">@{account.username}</small>}</span>}
          {closed && <span className="sr-only">{t('side.account', { name: account.label || account.username })}</span>}
        </div>
      )}
    </aside>
  )
}
