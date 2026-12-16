import { editorLabel } from '../settings'
import type { AppState, Project } from '../api/state'
import { betterAccount, accountName } from '../clone'
import { t, tn } from '../i18n'
import { accountLabelOf, statusOf, tileColor, tileLetter, type GitInfo } from '../projects'
import { workspaceHash } from '../workspace'
import { BrowseButton } from './BrowseDialog'
import { useState } from 'react'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
type Props = { p: Project; state: AppState; git: GitInfo | undefined; ask: Ask; onEdit: () => void; onAccount: (id: string) => void; onLocate: (to: string) => void; onRemove: () => void }

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** The panel on the right of the Projects list (board: Projects): details of the chosen project, its account, and quick actions. */
export function ProjectPanel({ p, state, git, ask, onEdit, onAccount, onLocate, onRemove }: Props) {
  const [problem, setProblem] = useState('')
  const kind = statusOf(p, git)
  const acct = accountLabelOf(p, state)
  const better = betterAccount(p, state)
  const tags = state.tags[p.path] ?? []
  const cols = state.collections.filter((c) => c.paths.includes(p.path))
  const def = state.accounts.find((a) => a.id === state.defaultAccount)
  const statusText =
    kind === 'changed' ? t('status.changed', { n: git?.changed ?? 0 })
    : kind === 'behind' ? t('status.behind', { n: git?.behind ?? 0 })
    : kind === 'ahead' ? t('status.ahead', { n: git?.ahead ?? 0 })
    : t(kind === 'unknown' ? 'status.unknown' : `status.${kind}`)
  const tone = kind === 'clean' ? 'ok' : kind === 'missing' || kind === 'error' ? 'bad' : kind === 'unknown' ? 'quiet' : 'warn'
  const open = async (app: string) => {
    setProblem('')
    try { await ask('open', { path: p.path, app }) } catch (e) { setProblem(t('projp.open.failed', { reason: reason(e) })) }
  }
  return (
    <aside className="card ppanel" data-testid="project-panel" data-path={p.path} aria-label={t('projp.aria', { name: p.name })}>
      <div className="row">
        <span className="ptile big" style={{ background: tileColor(p, state) }} aria-hidden="true">{tileLetter(p.name)}</span>
        <div className="pr-main">
          <strong className="ppanel-name" data-testid="panel-name">{p.name}</strong>
          <span className="muted mono small pr-sub" title={p.path}>{p.path}</span>
        </div>
      </div>
      {(tags.length > 0 || cols.length > 0) && (
        <div className="row wrap">
          {tags.map((x) => <span key={x} className="chip">{x}</span>)}
          {cols.map((c) => <span key={c.id} className="chip alt">{c.name}</span>)}
        </div>
      )}
      {p.missing ? (
        <div className="project-moved" data-testid="project-moved">
          <strong className="warn">{t('projects.moved.title')}</strong>
          <p className="muted small">{t('projects.moved.body')}</p>
          <div className="row">
            <BrowseButton mode="folder" start={p.path} ask={ask} testid="project-locate" label={t('projects.moved.locate.aria', { name: p.name })} text={t('projects.moved.locate')} onPick={onLocate} />
            <button type="button" className="btn" data-testid="project-remove-missing" aria-label={t('projects.moved.remove.aria', { name: p.name })} onClick={onRemove}>{t('projects.moved.remove')}</button>
          </div>
        </div>
      ) : (
        <div className="pfacts">
          <div className="fact"><span className="muted small">{t('projp.branch')}</span><span className="mono">{git?.branch || '-'}</span></div>
          <div className="fact"><span className="muted small">{t('projp.status')}</span><span className={tone === 'quiet' ? 'muted' : tone} data-testid="panel-status">{statusText}</span></div>
          <div className="fact wide"><span className="muted small">{t('projp.remote')}</span><span className="mono">{p.github || t('projp.noremote')}</span></div>
        </div>
      )}
      {p.warnings.length > 0 && <p className="warn small" data-testid="panel-warnings">{p.warnings.join(' ')}</p>}
      <div className="fact wide pacct">
        <span className="muted small">{t('projp.account')}</span>
        <span data-testid="project-account">{acct.label ? (acct.isDefault ? t('projects.account.default', { label: acct.label }) : acct.label) : t('projects.account.none')}</span>
        <select data-testid="project-account-select" aria-label={t('projects.account.change', { name: p.name })} value={p.account} disabled={p.missing} onChange={(e: { target: { value: string } }) => onAccount(e.target.value)}>
          <option value="">{t('projects.account.follow', { label: def ? accountName(def) : '-' })}</option>
          {state.accounts.map((a) => <option key={a.id} value={a.id}>{accountName(a)}</option>)}
        </select>
        {better && !p.missing && (
          <div className="row wrap" data-testid="project-better">
            <small className="warn">{t('projects.account.hint', { owner: p.github.split('/')[0] ?? '', label: acct.label || '-' })}</small>
            <button type="button" className="btn" data-testid="project-use-better" aria-label={t('projects.account.use.aria', { label: accountName(better), name: p.name })} onClick={() => onAccount(better.id)}>{t('projects.account.use', { label: accountName(better) })}</button>
          </div>
        )}
      </div>
      <span className="lbl">{t('projp.actions')}</span>
      <div className="pactions">
        {!p.missing && <button type="button" className="btn" data-testid="panel-code" onClick={() => void open('code')}>{t(editorLabel(state.editor))}</button>}
        {!p.missing && <button type="button" className="btn" data-testid="panel-explorer" onClick={() => void open('explorer')}>{t('projp.explorer')}</button>}
        {!p.missing && p.github !== '' && <button type="button" className="btn" data-testid="panel-github" onClick={() => void open('github')}>{t('projp.github')}</button>}
        <button type="button" className="btn" data-testid="project-edit" aria-label={t('projects.edit.aria', { name: p.name })} onClick={onEdit}>{t('projects.edit')}</button>
        {!p.missing && <a className="btn-primary" data-testid="project-workspace" href={workspaceHash(p.path)} aria-label={t('projects.workspace.aria', { name: p.name })}>{t('projp.workspace')}</a>}
      </div>
      {problem && <p className="bad small" role="alert" data-testid="panel-problem">{problem}</p>}
    </aside>
  )
}
