import { useEffect, useMemo, useState } from 'react'
import type { NavItem } from '../nav'
import type { AppState, Project } from '../api/state'
import { accountLabelOf } from '../projects'
import { t } from '../i18n'
import { pathFromHash, workspaceHash, type WorkView } from '../workspace'
import { useWorkspace } from '../useWorkspace'
import { DetailPanel } from './DetailPanel'
import { HistoryPanel } from './HistoryPanel'
import { PageHead } from './Page'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
type Props = { item: NavItem; connected: boolean; state: AppState | null; ask: Ask; hash: string }

/** The Git workspace. Patch 0027 reads and shows a project's branches, history and changes; actions arrive patch by patch. */
export function WorkspacePage({ item, connected, state, ask, hash }: Props) {
  const path = pathFromHash(hash)
  const project = state?.projects.find((p) => p.path === path) ?? null
  const { loaded, loading, error, refresh, loadMore } = useWorkspace(project ? project.path : '', ask)

  return (
    <section className="page" aria-labelledby="page-title">
      <PageHead item={item}>
        {project && <button type="button" className="btn" data-testid="ws-refresh" disabled={loading} onClick={() => void refresh()}>{loading ? t('ws.refreshing') : t('ws.refresh')}</button>}
      </PageHead>
      {!connected && <div className="card" data-testid="ws-offline"><p className="muted">{t('ws.offline')}</p></div>}
      {state && !project && <Picker state={state} missing={path !== ''} />}
      {state && project && (
        <>
          <Header project={project} state={state} view={loaded?.kind === 'view' ? loaded.view : null} />
          {error && <p className="bad" role="alert" data-testid="ws-error">{t('ws.error', { reason: error })}</p>}
          {loaded?.kind === 'problem' && (
            <div className="card" role="alert" data-testid="ws-problem">
              <h2>{loaded.problem.title}</h2>
              {loaded.problem.help && <p className="muted">{loaded.problem.help}</p>}
              {loaded.problem.details && <pre className="mono small wrap">{loaded.problem.details}</pre>}
            </div>
          )}
          {loaded?.kind === 'view' && <Panels view={loaded.view} path={project.path} ask={ask} loading={loading} onMore={loadMore} onChanged={() => void refresh()} />}
          {!loaded && !error && <div className="card" role="status" data-testid="ws-loading"><p className="muted">{t('ws.loading')}</p></div>}
        </>
      )}
    </section>
  )
}

function Picker({ state, missing }: { state: AppState; missing: boolean }) {
  const list = useMemo(() => [...state.projects].filter((p) => !p.missing).sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })), [state.projects])
  return (
    <div className="card" data-testid="ws-picker">
      <h2>{t('ws.pick.title')}</h2>
      <p className={missing ? 'bad' : 'muted'} data-testid="ws-pick-hint">{missing ? t('ws.pick.unknown') : t('ws.pick.body')}</p>
      {list.length === 0 && <p className="muted" data-testid="ws-pick-none">{t('ws.pick.none')}</p>}
      <ul className="folder-list">
        {list.map((p) => (
          <li key={p.path} className="folder-row" data-testid="ws-pick-item">
            <span><strong>{p.name}</strong> <span className="muted mono small" title={p.path}>{p.github || p.path}</span></span>
            <a className="btn" href={workspaceHash(p.path)} aria-label={t('ws.open.aria', { name: p.name })}>{t('ws.open')}</a>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Header({ project, state, view }: { project: Project; state: AppState; view: WorkView | null }) {
  const acct = accountLabelOf(project, state)
  return (
    <div className="ws-head" data-testid="ws-head">
      <div className="row ws-title">
        <h2 data-testid="ws-name">{project.name}</h2>
        <span className="muted mono small" data-testid="ws-path">{project.path}</span>
        {acct.label && <span className="pill info" data-testid="ws-account">{acct.label}</span>}
      </div>
      {view && (
        <div className="row">
          <span className="chip mono" data-testid="ws-branch">{view.branch || t('ws.detached')}</span>
          {view.ahead > 0 && <span className="pill ok" data-testid="ws-ahead">{t('ws.ahead', { n: view.ahead })}</span>}
          {view.behind > 0 && <span className="pill warn" data-testid="ws-behind">{t('ws.behind', { n: view.behind })}</span>}
          {view.operation && <span className="pill warn" data-testid="ws-operation">{t('ws.operation', { name: view.operation })}</span>}
        </div>
      )}
    </div>
  )
}

function Panels({ view, path, ask, loading, onMore, onChanged }: { view: WorkView; path: string; ask: Ask; loading: boolean; onMore: () => void; onChanged: () => void }) {
  const [selected, setSelected] = useState('')
  const local = view.refs.filter((r) => r.kind === 'local')
  const remote = view.refs.filter((r) => r.kind === 'remote' && !r.name.endsWith('/HEAD'))
  const tags = view.refs.filter((r) => r.kind === 'tag')
  // a commit that is no longer in the list (after a refresh) is forgotten
  const stillThere = selected !== '' && view.commits.some((c) => c.hash === selected)
  useEffect(() => { if (selected !== '' && !stillThere) setSelected('') }, [selected, stillThere])
  return (
    <div className="ws-grid" data-testid="ws-panels">
      <aside className="card ws-side" aria-label={t('ws.branches')}>
        <div className="lbl">{t('ws.branches.local', { n: local.length })}</div>
        <ul className="ws-list" data-testid="ws-local">
          {local.map((r) => <li key={r.full} className={r.current ? 'on' : ''} data-testid="ws-ref" data-current={r.current}><span className="mono grow">{r.name}</span>{r.track && <span className="muted small">{r.track}</span>}</li>)}
        </ul>
        {remote.length > 0 && <div className="lbl">{t('ws.branches.remote', { n: remote.length })}</div>}
        <ul className="ws-list" data-testid="ws-remote">{remote.map((r) => <li key={r.full}><span className="mono">{r.name}</span></li>)}</ul>
        {tags.length > 0 && <div className="lbl">{t('ws.branches.tags', { n: tags.length })}</div>}
        <ul className="ws-list" data-testid="ws-tags">{tags.map((r) => <li key={r.full}><span className="mono">{r.name}</span></li>)}</ul>
        {view.stashes.length > 0 && <div className="lbl">{t('ws.branches.stashes', { n: view.stashes.length })}</div>}
        <ul className="ws-list" data-testid="ws-stashes">{view.stashes.map((s) => <li key={s.hash || s.ref}><span className="mono small">{`${s.ref}: ${s.message}`}</span></li>)}</ul>
      </aside>
      <HistoryPanel commits={view.commits} width={view.width} more={view.more} selected={stillThere ? selected : ''} onSelect={setSelected} onMore={onMore} loading={loading} head={view.head} />
      <DetailPanel path={path} ask={ask} commit={stillThere ? selected : ''} view={view} onBack={() => setSelected('')} onChanged={onChanged} />
    </div>
  )
}
