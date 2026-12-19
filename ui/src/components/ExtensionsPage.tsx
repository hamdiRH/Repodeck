import { useState } from 'react'
import type { NavItem } from '../nav'
import { t } from '../i18n'
import { EXT_TABS, PLANNED, tabCount, type ExtTab } from '../extensions'
import { PageHead } from './Page'

/** Board "Extensions": a preview of what extensions will look like. Nothing installs; the buttons stay off. */
export function ExtensionsPage({ item }: { item: NavItem }) {
  const [tab, setTab] = useState<ExtTab>('browse')
  return (
    <section className="page" aria-labelledby="page-title">
      <PageHead item={item}>
        <span className="pill warn" data-testid="ext-preview">{t('ext.preview')}</span>
      </PageHead>
      <div className="ext-banner" data-testid="ext-banner">{t('ext.banner')}</div>
      <div className="ext-tabs" role="tablist">
        {EXT_TABS.map((k) => (
          <button key={k} type="button" role="tab" className={tab === k ? 'ext-tab on' : 'ext-tab'} aria-selected={tab === k} data-testid={`ext-tab-${k}`} onClick={() => setTab(k)}>
            {t(`ext.tab.${k}`, { n: tabCount(k) })}
          </button>
        ))}
      </div>
      {tab === 'browse' ? (
        <div className="ext-grid" data-testid="ext-grid">
          {PLANNED.map((x) => (
            <div key={x.id} className="card ext-card" data-testid="ext-card" data-id={x.id}>
              <div className="ext-top">
                <div className="ext-tile" style={{ background: x.color }} aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={x.icon} /></svg>
                </div>
                <div className="ext-name"><strong>{t(x.name)}</strong><span className="muted mono">{t('ext.by')}</span></div>
                <span className="pill warn small">{t('ext.planned')}</span>
              </div>
              <div className="muted ext-desc">{t(x.desc)}</div>
              <div className="ext-foot">
                <span className="muted ext-need">{t('ext.needs', { what: t(x.need) })}</span>
                <button type="button" className="btn" disabled data-testid="ext-install">{t('ext.install')}</button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="card empty" data-testid="ext-empty">
          <strong>{t(tab === 'installed' ? 'ext.none.installed' : 'ext.none.updates')}</strong>
          <p className="muted">{t('ext.none.body')}</p>
        </div>
      )}
    </section>
  )
}
