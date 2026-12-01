import type { NavItem } from '../nav'

/** Placeholder page. Each one is replaced by its real screen in the sprint shown in the pill. */
export function Page({ item }: { item: NavItem }) {
  return (
    <section className="page" aria-labelledby="page-title">
      <div className="page-head">
        <div className="tile" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d={item.icon} />
          </svg>
        </div>
        <div>
          <h1 id="page-title">{item.label}</h1>
          <p>{item.blurb}</p>
        </div>
        <span className="spacer" />
        <span className="pill warn" data-testid="planned">Planned: {item.sprint}</span>
      </div>
      <div className="card">
        <p className="muted">This screen is part of the approved design. It is built in {item.sprint}.</p>
      </div>
    </section>
  )
}
