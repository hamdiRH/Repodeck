import { useState } from 'react'
import { t } from '../i18n'
import { patchBlocker, prBlocker } from '../console'
import type { WorkView } from '../workspace'
import type { NoticeData } from './Notice'
import { PatchDialog } from './PatchDialog'
import { Ico } from './Ico'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
type Props = { view: WorkView; path: string; ask: Ask; consoleOpen: boolean; onConsole: () => void; activityOpen: boolean; onActivity: () => void; onChanged: () => void; onNotice: (n: NoticeData) => void }

/** Pull request, Apply patch and Console in the header of the Workspace board. */
export function ExtraButtons({ view, path, ask, consoleOpen, onConsole, activityOpen, onActivity, onChanged, onNotice }: Props) {
  const [patch, setPatch] = useState(false)
  const pr = prBlocker(view)
  const ap = patchBlocker(view)
  const openPr = async () => {
    try {
      const res = await ask('open', { path, app: 'pr' })
      const p = res && typeof res.problem === 'object' && res.problem ? (res.problem as Record<string, unknown>) : null
      if (p) onNotice({ tone: 'bad', text: '', problem: { title: String(p.title ?? ''), help: String(p.help ?? ''), details: String(p.details ?? ''), fixes: [] } })
      else onNotice({ tone: 'good', text: t('pr.opened'), problem: null })
    } catch (e) {
      onNotice({ tone: 'bad', text: t('pr.failed', { reason: e instanceof Error ? e.message : String(e) }), problem: null })
    }
  }
  return (
    <>
      <button type="button" className="btn tb" data-testid="pr-btn" disabled={pr !== ''} title={pr !== '' ? t(pr) : t('pr.hint')} onClick={() => void openPr()}><Ico name="pr" /><span>{t('pr.button')}</span></button>
      <button type="button" className="btn tb" data-testid="patch-btn" disabled={ap !== ''} title={ap !== '' ? t(ap) : t('patch.hint')} onClick={() => setPatch(true)}><Ico name="patch" /><span>{t('patch.button')}</span></button>
      <button type="button" className="btn tb" data-testid="console-btn" aria-pressed={consoleOpen} onClick={onConsole}><Ico name="terminal" /><span>{t('console.button')}</span></button>
      <button type="button" className="btn tb" data-testid="activity-btn" aria-pressed={activityOpen} onClick={onActivity}><Ico name="activity" /><span>{t('activity.button')}</span></button>
      {patch && <PatchDialog view={view} path={path} ask={ask} onChanged={onChanged} onNotice={onNotice} onClose={() => setPatch(false)} />}
    </>
  )
}
