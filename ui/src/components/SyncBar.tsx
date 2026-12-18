import { t } from '../i18n'
import { ProblemDetails } from './ProblemDetails'
import { Ico } from './Ico'
import { StateCard } from './StateCard'
import { fixPlan, pushLabel, syncBlocker, type SyncKind } from '../sync'
import type { useSync } from '../useSync'
import type { WorkView } from '../workspace'

type Sync = ReturnType<typeof useSync>

/** Fetch, Pull and Push, placed in the header like the Workspace board (Pull, then Push as the main button). Fetch is added for the sake of checking the remote without changing anything. */
export function SyncButtons({ view, sync }: { view: WorkView | null; sync: Sync }) {
  const busy = sync.busy !== ''
  const why = (k: 'fetch' | 'pull' | 'push') => { const b = syncBlocker(k, view); return b ? t(b) : '' }
  return (
    <>
      <button type="button" className="btn tb" data-testid="sync-fetch" disabled={busy || why('fetch') !== ''} title={t('sync.fetch.hint')} onClick={() => sync.run('fetch')}><Ico name="fetch" /><span>{sync.busy === 'fetch' ? t('sync.working') : t('sync.fetch')}</span></button>
      <button type="button" className="btn tb" data-testid="sync-pull" disabled={busy || why('pull') !== ''} title={why('pull')} onClick={() => sync.run('pull')}><Ico name="pull" /><span>{sync.busy === 'pull' ? t('sync.working') : t('sync.pull')}</span></button>
      <button type="button" className="btn-primary tb" data-testid="sync-push" disabled={busy || why('push') !== ''} title={why('push')} onClick={() => sync.run('push')}><Ico name="push" /><span>{sync.busy === 'push' ? t('sync.working') : t(pushLabel(view))}</span></button>
    </>
  )
}

/** The result of the last Fetch, Pull or Push, the choice after a diverged pull, and buttons for the fixes the engine suggests. */
export type WrongAccount = { repo: string; owner: string; current: string; target: string; onSwitch: () => void }

export function SyncNotice({ view, sync, wrong }: { view: WorkView | null; sync: Sync; wrong?: WrongAccount | null }) {
  const s = sync.status
  const reasons = (['pull', 'push'] as const).map((k) => syncBlocker(k, view)).filter((x, i, a) => x !== '' && x !== 'sync.block.nothing' && a.indexOf(x) === i)
  return (
    <>
      {s && wrong && s.problem && (
        <StateCard testid="wrong-account" tone="bad" kind={t('state.kind.auth')} title={t('state.wrong.title')} text={t('state.wrong.body', { repo: wrong.repo, owner: wrong.owner, current: wrong.current })}
          actions={(
            <>
              <button type="button" className="btn-primary" data-testid="wrong-switch" disabled={sync.busy !== ''} onClick={wrong.onSwitch}>{t('state.wrong.switch', { account: wrong.target })}</button>
              <button type="button" className="btn ghost small" data-testid="wrong-dismiss" onClick={sync.clear}>{t('sync.dismiss')}</button>
            </>
          )}>
          <ProblemDetails details={s.problem.details} title={s.problem.title} />
        </StateCard>
      )}
      {s && !(wrong && s.problem) && (
        <div className="card ws-sync" role={s.tone === 'bad' ? 'alert' : 'status'} data-testid="sync-status" data-tone={s.tone}>
          {s.text && <p className={s.tone} data-testid="sync-message">{s.text}</p>}
          {s.problem && (
            <div data-testid="sync-problem">
              {s.problem.title && <p className="bad"><strong>{s.problem.title}</strong></p>}
              {s.problem.help && <p className="muted small">{s.problem.help}</p>}
              <ProblemDetails details={s.problem.details} title={s.problem.title} autoOpen />
              <div className="row">
                {s.problem.fixes.map((f) => <FixButton key={f.id} id={f.id} label={f.label} retry={s.retry} sync={sync} />)}
              </div>
            </div>
          )}
          <button type="button" className="btn small" data-testid="sync-dismiss" onClick={sync.clear}>{t('sync.dismiss')}</button>
        </div>
      )}
      {view && reasons.length > 0 && <small className="muted" data-testid="sync-why">{t(reasons[0] as Exclude<typeof reasons[0], ''>)}</small>}
      {sync.diverged && view && (
        <div className="modal-backdrop">
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="div-title" data-testid="diverged-dialog">
            <h2 id="div-title" className="modal-title">{t('sync.diverged.title')}</h2>
            <p className="muted">{t('sync.diverged.body', { branch: view.branch, upstream: view.upstream || t('sync.remote') })}</p>
            <ul className="small muted">
              <li>{t('sync.diverged.merge')}</li>
              <li>{t('sync.diverged.rebase')}</li>
            </ul>
            <div className="modal-foot">
              <span className="spacer" />
              <button type="button" className="btn" data-testid="diverged-cancel" autoFocus onClick={sync.cancelDiverged}>{t('branch.cancel')}</button>
              <button type="button" className="btn" data-testid="diverged-rebase" onClick={() => sync.combine('pull-rebase')}>{t('sync.rebase')}</button>
              <button type="button" className="btn-primary" data-testid="diverged-merge" onClick={() => sync.combine('pull-merge')}>{t('sync.merge')}</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

function FixButton({ id, label, retry, sync }: { id: string; label: string; retry: SyncKind | null; sync: Sync }) {
  const plan = fixPlan(id)
  const hidden = !plan || (plan.kind === 'stash-retry' && !retry)
  if (hidden) return null
  const test = `fix-${id}`
  return plan.kind === 'link'
    ? <a className="btn" data-testid={test} href={plan.href}>{label}</a>
    : <button type="button" className="btn" data-testid={test} disabled={sync.busy !== ''} onClick={() => sync.fix(id, retry)}>{label}</button>
}
