import type { NavItem } from '../nav'
import { t } from '../i18n'

/** Placeholder page. Each one is replaced by its real screen in the sprint shown in the pill. */
export function Page({ item }: { item: NavItem }) {
  const when = item.sprint === null ? t('sprint.after') : t('sprint.label', { n: item.sprint })
  return (
    <section className="page" aria-labelledby="page-title">
      <div className="page-head">
        <div className="tile" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d={item.icon} />
          </svg>
        </div>
        <div>
          <h1 id="page-title">{t(item.label)}</h1>
          <p>{t(item.blurb)}</p>
        </div>
        <span className="spacer" />
        <span className="pill warn" data-testid="planned">{t('page.planned', { when })}</span>
      </div>
      <div className="card">
        <p className="muted">{t('page.plannedBody', { when })}</p>
      </div>
    </section>
  )
}
