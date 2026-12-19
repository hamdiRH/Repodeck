import { useState } from 'react'
import type { AppState } from '../api/state'
import { startFolder } from '../browse'
import { t } from '../i18n'
import { BrowseButton } from './BrowseDialog'
import { StateCard } from './StateCard'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
export const GIT_DOWNLOAD = 'https://git-scm.com/download/win'

/** Board "States", card "Git was not found": Repodeck cannot work without Git, so this shows above every page until Git is found. */
export function GitMissingCard({ state, ask, refresh }: { state: AppState | null; ask: Ask; refresh: () => Promise<void> }) {
  const [problem, setProblem] = useState('')
  const [details, setDetails] = useState(false)
  if (!state || state.gitFound) return null
  const choose = async (exe: string) => {
    setProblem('')
    try { await ask('git-exe', { exe }); await refresh() } catch (e) { setProblem(e instanceof Error ? e.message : String(e)) }
  }
  return (
    <StateCard testid="git-missing" tone="bad" kind={t('state.kind.blocking')} title={t('state.git.title')} text={t('state.git.body')}
      actions={(
        <>
          <BrowseButton mode="file" start={startFolder('C:\\Program Files\\Git\\cmd\\git.exe', 'file')} ask={ask} testid="git-choose" label={t('state.git.choose.aria')} text={t('state.git.choose')} onPick={(p) => void choose(p)} />
          <a className="btn" href={GIT_DOWNLOAD} target="_blank" rel="noopener noreferrer" data-testid="git-download">{t('state.git.download')}</a>
          <button type="button" className="btn ghost small" data-testid="git-details-btn" aria-expanded={details} onClick={() => setDetails(!details)}>{t('state.details')}</button>
        </>
      )}>
      {problem && <p className="bad" role="alert" data-testid="git-error">{problem}</p>}
      {details && <p className="muted small" data-testid="git-details">{t('state.git.details')}</p>}
    </StateCard>
  )
}
