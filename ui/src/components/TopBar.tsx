import { useState, type ReactNode } from 'react'
import type { NavItem } from '../nav'
import type { AppState, Project } from '../api/state'
import { accountLabelOf } from '../projects'
import { t, tn } from '../i18n'
import { pullChip, type Pulls } from '../sections'
import { workspaceHash, type WorkView } from '../workspace'
import { parseBranchAnswer, stashBlocker } from '../branches'
import { canSwitch } from '../sections'
import { branchesFor, popTarget, projectsFor } from '../topbar'
import { TopMenu } from './TopMenu'
import { Ico } from './Ico'
import type { NoticeData } from './Notice'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
type Props = { item: NavItem; project: Project; state: AppState; view: WorkView | null; path: string; ask: Ask; pulls: Pulls | null; onPulls: () => void; onChanged: () => void; onNotice: (n: NoticeData) => void; onCommand: (name: 'create' | 'stash' | 'pop') => void; children: ReactNode }

/** The top bar of the Workspace board (reference: GitKraken, review point 5): project and branch pickers on the left, icon buttons with a label under them on the right. */
export function TopBar({ item, project, state, view, path, ask, pulls, onPulls, onChanged, onNotice, onCommand, children }: Props) {
  const acct = accountLabelOf(project, state)
  const stop = view ? stashBlocker(view) : 'branch.stash.none'
  const pop = view ? popTarget(view) : null
  const chip = pullChip(pulls)
  return (
    <div className="page-head ws-top" data-testid="ws-top">
      <h1 id="page-title" className="sr-only">{t(item.label)}</h1>
      <div className="row ws-head" data-testid="ws-head">
        <ProjectPicker project={project} state={state} />
        {acct.label && <span className="pill info" data-testid="ws-account">{acct.label}</span>}
        {view && <BranchPicker view={view} path={path} ask={ask} onChanged={onChanged} onNotice={onNotice} />}
        {view && view.ahead > 0 && <span className="pill ok" data-testid="ws-ahead">{t('ws.ahead', { n: view.ahead })}</span>}
        {view && view.behind > 0 && <span className="pill warn" data-testid="ws-behind">{t('ws.behind', { n: view.behind })}</span>}
        {chip && <button type="button" className="pill info pr-chip" data-testid="ws-pulls-chip" title={chip.drafts > 0 ? t('top.pulls.drafts', { n: chip.drafts }) : t('top.pulls.hint')} onClick={onPulls}>{tn('top.pulls', chip.n)}</button>}
        {view && view.operation && <span className="pill warn" data-testid="ws-operation">{t('ws.operation', { name: view.operation })}</span>}
      </div>
      <span className="spacer" />
      <div className="top-tools" role="toolbar" aria-label={t('top.tools')}>
        {children}
        {view && (
          <>
            <button type="button" className="btn tb" data-testid="top-branch" disabled={view.operation !== ''} title={t('top.branch.hint')} onClick={() => onCommand('create')}><Ico name="branch" /><span>{t('top.branch')}</span></button>
            <button type="button" className="btn tb" data-testid="top-stash" disabled={stop !== ''} title={stop !== '' ? t(stop) : t('top.stash.hint')} onClick={() => onCommand('stash')}><Ico name="stash" /><span>{t('top.stash')}</span></button>
            <button type="button" className="btn tb" data-testid="top-pop" disabled={!pop || view.operation !== ''} title={pop ? t('top.pop.hint', { ref: pop.ref }) : t('top.pop.none')} onClick={() => onCommand('pop')}><Ico name="pop" /><span>{t('top.pop')}</span></button>
          </>
        )}
      </div>
    </div>
  )
}

function ProjectPicker({ project, state }: { project: Project; state: AppState }) {
  const [filter, setFilter] = useState('')
  const list = projectsFor(state.projects, filter)
  return (
    <TopMenu testid="top-project" label={t('top.project.aria', { name: project.name })}
      button={<span className="top-label"><span className="top-cap">{t('top.cap.repo')}</span><strong data-testid="ws-name">{project.name}</strong><span className="muted mono small top-path" data-testid="ws-path">{project.path}</span></span>}>
      {(close) => (
        <>
          <input className="ws-input" data-testid="top-project-filter" type="search" value={filter} placeholder={t('top.project.filter')} aria-label={t('top.project.filter')} autoComplete="off" autoFocus
            onChange={(e: { target: { value: string } }) => setFilter(e.target.value)} />
          <ul className="ws-list" role="listbox">
            {list.map((p) => (
              <li key={p.path} data-current={p.path === project.path}>
                <a className="ws-file" data-testid="top-project-item" href={workspaceHash(p.path)} onClick={close}>
                  <span className="grow">{p.name}</span><span className="muted mono small">{p.github || ''}</span>
                </a>
              </li>
            ))}
            {list.length === 0 && <li className="muted small" data-testid="top-project-none">{t('top.none')}</li>}
          </ul>
        </>
      )}
    </TopMenu>
  )
}

function BranchPicker({ view, path, ask, onChanged, onNotice }: { view: WorkView; path: string; ask: Ask; onChanged: () => void; onNotice: (n: NoticeData) => void }) {
  const [filter, setFilter] = useState('')
  const list = branchesFor(view.refs, filter)
  const go = async (full: string, close: () => void) => {
    close()
    try {
      const res = parseBranchAnswer(await ask('git-branch', { path, git: { op: 'checkout', ref: full, name: '', branch: view.branch, operation: view.operation } }))
      if (res.kind === 'problem') onNotice({ tone: 'bad', text: '', problem: res.problem })
      else { onNotice({ tone: res.conflicts ? 'warn' : 'good', text: res.message, problem: null }); onChanged() }
    } catch (e) {
      onNotice({ tone: 'bad', text: t('branch.failed', { reason: e instanceof Error ? e.message : String(e) }), problem: null })
    }
  }
  return (
    <TopMenu testid="top-branch-pick" label={t('top.branch.aria', { name: view.branch || t('ws.detached') })}
      button={<span className="top-label"><span className="top-cap">{t('top.cap.branch')}</span><strong className="mono" data-testid="ws-branch">{view.branch || t('ws.detached')}</strong></span>}>
      {(close) => (
        <>
          <input className="ws-input" data-testid="top-branch-filter" type="search" value={filter} placeholder={t('branch.filter')} aria-label={t('branch.filter')} autoComplete="off" autoFocus
            onChange={(e: { target: { value: string } }) => setFilter(e.target.value)} />
          <ul className="ws-list" role="listbox">
            {list.map((r) => (
              <li key={r.full} className={r.current ? 'cur' : ''} data-testid="top-branch-item" data-current={r.current}>
                <button type="button" className="ws-file" disabled={r.current || !canSwitch(r, view.operation)} title={view.operation !== '' ? t('branch.block.operation') : t('sec.switch.hint')} onClick={() => void go(r.full, close)}>
                  <span className="mono grow">{r.name}</span>{r.current && <span className="pill ok small">{t('ws.head')}</span>}
                </button>
              </li>
            ))}
            {list.length === 0 && <li className="muted small" data-testid="top-branch-none">{t('top.none')}</li>}
          </ul>
        </>
      )}
    </TopMenu>
  )
}
