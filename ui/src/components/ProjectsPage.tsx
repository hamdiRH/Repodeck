import { useState } from 'react'
import type { NavItem } from '../nav'
import type { AppState } from '../api/state'
import { t, tn } from '../i18n'
import type { ScanResult } from '../scan'
import { PageHead } from './Page'
import { ScanDialog } from './ScanDialog'

type Props = { item: NavItem; connected: boolean; state: AppState | null; ask: (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>; refresh: () => Promise<void> }

/** The Projects screen. This step has the scan and the count; the project list comes next. */
export function ProjectsPage({ item, connected, state, ask, refresh }: Props) {
  const [scanning, setScanning] = useState(false)
  const [last, setLast] = useState<ScanResult | null>(null)
  const count = state ? state.projects.length : 0
  return (
    <section className="page" aria-labelledby="page-title">
      <PageHead item={item}>
        {state && count > 0 && <span className="muted" data-testid="projects-count">{tn('projects.count', count)}</span>}
        <button type="button" className="btn-primary" data-testid="open-scan" disabled={!state} onClick={() => setScanning(true)}>{t('projects.scan')}</button>
      </PageHead>
      {!connected && <div className="card" data-testid="projects-offline"><p className="muted">{t('projects.offline')}</p></div>}
      {state && (
        <div className="card empty" data-testid={count === 0 ? 'projects-empty' : 'projects-summary'}>
          {count === 0 ? (
            <>
              <h2>{t('projects.empty.title')}</h2>
              <p className="muted">{t('projects.empty.body')}</p>
            </>
          ) : (
            <h2>{tn('projects.count', count)}</h2>
          )}
          <p className="muted" data-testid="projects-folders">{tn('projects.summary', state.folders.length, { depth: state.scanDepth })}</p>
          {last && <p className="muted" data-testid="projects-last">{t('projects.lastScan', { added: last.added, total: last.total })}</p>}
        </div>
      )}
      {scanning && state && (
        <ScanDialog initialFolders={state.folders} initialDepth={state.scanDepth} ask={ask} onScanned={(r) => { setLast(r); void refresh() }} onClose={() => setScanning(false)} />
      )}
    </section>
  )
}
