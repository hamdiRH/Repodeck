import { Mark, WORDMARK } from './Mark'
import { NAV, type PageId } from '../nav'
import type { Theme } from '../theme'
import type { EngineStatus } from '../useEngine'
import type { UpdateState } from '../api/update'
import { t } from '../i18n'
import { UpdateCard } from './UpdateCard'

type Props = { page: PageId; onNavigate: (id: PageId) => void; theme: Theme; onToggleTheme: () => void; engine: EngineStatus; update: UpdateState; onUpdate: () => void }

export function Sidebar({ page, onNavigate, theme, onToggleTheme, engine, update, onUpdate }: Props) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <Mark size={28} />
        <span className="wordmark">{WORDMARK[0]}<span>{WORDMARK[1]}</span></span>
      </div>
      <nav aria-label={t('nav.main')}>
        {NAV.map((n) => (
          <button
            key={n.id}
            type="button"
            className={n.id === page ? 'nav on' : 'nav'}
            aria-current={n.id === page ? 'page' : undefined}
            onClick={() => onNavigate(n.id)}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={n.icon} />
            </svg>
            {t(n.label)}
          </button>
        ))}
      </nav>
      <span className="spacer" />
      <UpdateCard state={update} onApply={onUpdate} />
      <div className="engine-row" data-testid="engine-status" data-state={engine.kind} title={engine.kind === 'offline' ? engine.reason : undefined}>
        <span className={`dot ${engine.kind}`} aria-hidden="true" />
        {engine.kind === 'connected' ? t('engine.connected') : engine.kind === 'checking' ? t('engine.checking') : t('engine.offline')}
      </div>
      <div className="theme-row">
        <span>{t('theme.label')}</span>
        <button type="button" className="theme-toggle" data-testid="theme-toggle" role="switch" aria-checked={theme === 'light'} aria-label={t('theme.lightAria')} onClick={onToggleTheme}>
          {theme === 'light' ? t('theme.light') : t('theme.dark')}
        </button>
      </div>
    </aside>
  )
}
