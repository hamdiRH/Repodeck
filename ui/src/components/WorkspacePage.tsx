import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { NavItem } from '../nav'
import type { AppState } from '../api/state'
import { t } from '../i18n'
import { pathFromHash, workspaceHash, type WorkView } from '../workspace'
import { useWorkspace } from '../useWorkspace'
import { BranchPanel } from './BranchPanel'
import { DetailPanel } from './DetailPanel'
import { DiffPanel } from './DiffPanel'
import { HistoryPanel } from './HistoryPanel'
import { CommitMenu, type MenuState } from './CommitMenu'
import type { Side } from '../changes'
import { PageHead } from './Page'
import { TopBar } from './TopBar'
import { Ico } from './Ico'
import type { TopCommand } from '../topbar'
import { SyncButtons, SyncNotice, type WrongAccount } from './SyncBar'
import { accountName, betterAccount, effectiveAccountId } from '../clone'
import { ToolButtons } from './ToolButtons'
import { ConflictsScreen } from './ConflictsScreen'
import { isConflictOp } from '../conflicts'
import { NoticeCard, type NoticeData } from './Notice'
import { useSync } from '../useSync'
import { DEFAULTS, LIMITS, columns, dragged, fit, loadSizes, saveSizes, type Sizes } from '../panels'
import { Splitter } from './Splitter'
import { useConsole } from '../useConsole'
import { ConsolePanel } from './ConsolePanel'
import { ActivityDrawer } from './ActivityDrawer'
import { ExtraButtons } from './ExtraButtons'
import { useLive } from '../useLive'
import { usePulls } from '../usePulls'
import { BottomDrawer } from './BottomDrawer'
import { LinkOpener, ProblemDetails } from './ProblemDetails'
import { nextTab, type DrawerTab } from '../drawer'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
type Props = { item: NavItem; connected: boolean; state: AppState | null; ask: Ask; hash: string }

/** The Git workspace. Patch 0027 reads and shows a project's branches, history and changes; actions arrive patch by patch. */
export function WorkspacePage({ item, connected, state, ask, hash }: Props) {
  const path = pathFromHash(hash)
  const project = state?.projects.find((p) => p.path === path) ?? null
  const { loaded, loading, error, refresh, loadMore, stamp } = useWorkspace(project ? project.path : '', ask)
  useLive(project ? project.path : '', ask, stamp, refresh, loading, !!project && !error)
  const [showAnyway, setShowAnyway] = useState(false)
  const [notice, setNotice] = useState<NoticeData | null>(null)
  // Remember that this project was opened, for the Recent chip on the Projects screen.
  useEffect(() => { if (project && connected) void ask('project-opened', { path: project.path }).catch(() => undefined) }, [project?.path, connected]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setNotice(null); setShowAnyway(false); setDrawer(null) }, [project?.path])
  useEffect(() => { if (loaded?.kind === 'view' && loaded.view.operation === '') setShowAnyway(false) }, [loaded])
  const current = loaded?.kind === 'view' ? loaded.view : null
  const [drawer, setDrawer] = useState<DrawerTab | null>(null)
  const [cmd, setCmd] = useState<TopCommand | null>(null)
  const consoleOpen = drawer === 'console'
  const activityOpen = drawer === 'activity'
  const [fill, setFill] = useState({ text: '', n: 0 })
  useEffect(() => { if (!consoleOpen) setFill((f) => (f.text === '' ? f : { text: '', n: f.n })) }, [consoleOpen])
  const con = useConsole(project ? project.path : '', consoleOpen, ask, () => void refresh())
  // One GitHub call per project feeds both the top bar chip and the Pull requests section.
  const pulls = usePulls(project ? project.path : '', !!current, current ? `${current.branch}|${current.head}` : '', ask)
  const [pullsFocus, setPullsFocus] = useState(0)
  const sync = useSync(project ? project.path : '', current, ask, () => void refresh())
  // board States, "wrong account": GitHub refused access and another account is the owner of this repository
  const better = project && state && sync.status?.problem?.fixes.some((f) => f.id === 'signin') ? betterAccount(project, state) : null
  const wrong: WrongAccount | null = project && state && better ? {
    repo: project.github, owner: project.github.split('/')[0] ?? '', target: accountName(better),
    current: accountName(state.accounts.find((a) => a.id === effectiveAccountId(project, state)) ?? better),
    onSwitch: () => { const retry = sync.status?.retry ?? 'push'; void ask('assign', { path: project.path, id: better.id }).then(() => refresh()).then(() => sync.run(retry)).catch((e: unknown) => setNotice({ tone: 'bad', text: e instanceof Error ? e.message : String(e), problem: null })) },
  } : null

  const openLink = useCallback((url: string) => { if (project) void ask('open', { path: project.path, app: 'link', url }).catch(() => undefined) }, [project, ask])
  return (
    <LinkOpener.Provider value={project ? openLink : null}>
    <section className="page ws-page" aria-labelledby="page-title">
      {project && state ? (
        <TopBar item={item} project={project} state={state} view={current} path={project.path} ask={ask} pulls={pulls.data} onPulls={() => setPullsFocus((n) => n + 1)} onChanged={() => void refresh()} onNotice={setNotice} onCommand={(name) => setCmd((c) => ({ name, n: (c?.n ?? 0) + 1 }))}>
        {project && current && <ToolButtons view={current} path={project.path} ask={ask} onChanged={() => void refresh()} onNotice={setNotice} />}
        {project && current && <ExtraButtons view={current} path={project.path} ask={ask} consoleOpen={consoleOpen} onConsole={() => setDrawer((d) => nextTab(d, 'console'))} activityOpen={activityOpen} onActivity={() => setDrawer((d) => nextTab(d, 'activity'))} onChanged={() => void refresh()} onNotice={setNotice} />}
        {project && current && <SyncButtons view={current} sync={sync} />}
        {project && <button type="button" className="btn tb" data-testid="ws-refresh" disabled={loading} onClick={() => void refresh()}><Ico name="refresh" /><span>{loading ? t('ws.refreshing') : t('ws.refresh')}</span></button>}
        </TopBar>
      ) : <PageHead item={item} />}
      {!connected && <div className="card" data-testid="ws-offline"><p className="muted">{t('ws.offline')}</p></div>}
      {state && !project && <Picker state={state} missing={path !== ''} />}
      {state && project && (
        <>
          <SyncNotice view={current} sync={sync} wrong={wrong} />
          <NoticeCard notice={notice} onClose={() => setNotice(null)} />
          {error && <p className="bad" role="alert" data-testid="ws-error">{t('ws.error', { reason: error })}</p>}
          {loaded?.kind === 'problem' && (
            <div className="card" role="alert" data-testid="ws-problem">
              <h2>{loaded.problem.title}</h2>
              {loaded.problem.help && <p className="muted">{loaded.problem.help}</p>}
              <ProblemDetails details={loaded.problem.details} title={loaded.problem.title} />
            </div>
          )}
          {loaded?.kind === 'view' && isConflictOp(loaded.view.operation) && !showAnyway && <ConflictsScreen view={loaded.view} path={project.path} ask={ask} onChanged={() => void refresh()} onNotice={setNotice} onShowWorkspace={() => setShowAnyway(true)} />}
          {loaded?.kind === 'view' && (!isConflictOp(loaded.view.operation) || showAnyway) && <Panels cmd={cmd} pulls={pulls} pullsFocus={pullsFocus} view={loaded.view} path={project.path} github={project.github} ask={ask} loading={loading} onMore={loadMore} onChanged={() => void refresh()} onNotice={setNotice} />}
          {drawer && (
            <BottomDrawer tab={drawer} onTab={setDrawer}>
              {drawer === 'console' && <ConsolePanel con={con} fill={fill} onClose={() => setDrawer(null)} />}
              {drawer === 'activity' && <ActivityDrawer path={project.path} ask={ask} onClose={() => setDrawer(null)} onConsole={(command) => { setFill((f) => ({ text: command, n: f.n + 1 })); setDrawer('console') }} />}
            </BottomDrawer>
          )}
          {!loaded && !error && <div className="card" role="status" data-testid="ws-loading"><p className="muted">{t('ws.loading')}</p></div>}
        </>
      )}
    </section>
    </LinkOpener.Provider>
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

function Panels({ cmd, pulls, pullsFocus, view, path, github, ask, loading, onMore, onChanged, onNotice }: { cmd: TopCommand | null; pulls: ReturnType<typeof usePulls>; pullsFocus: number; view: WorkView; path: string; github: string; ask: Ask; loading: boolean; onMore: () => void; onChanged: () => void; onNotice: (n: NoticeData) => void }) {
  const [selected, setSelectedRaw] = useState('')
  const [file, setFile] = useState('')
  const [side, setSide] = useState<Side | ''>('')
  const [menu, setMenu] = useState<MenuState | null>(null)
  const closeMenu = useCallback(() => setMenu(null), [])
  // choosing another commit closes the file that was open
  const setSelected = (hash: string) => { setSelectedRaw(hash); setFile(''); setSide('') }
  const openFile = (f: string, s: Side | '') => { setFile(f); setSide(s) }
  // a commit that is no longer in the list (after a refresh) is forgotten
  const stillThere = selected !== '' && view.commits.some((c) => c.hash === selected)
  // a file of the working folder that is no longer changed (reverted, committed) has nothing left to show
  useEffect(() => {
    if (file === '' || (selected !== '' && stillThere)) return
    const c = view.changes.find((x) => x.path === file)
    if (!c) { setFile(''); setSide(''); return }
    if (side === 'staged' && !c.staged) { if (c.unstaged) setSide('unstaged'); else { setFile(''); setSide('') } }
    else if (side === 'unstaged' && !c.unstaged) { if (c.staged) setSide('staged'); else { setFile(''); setSide('') } }
  }, [file, side, selected, stillThere, view.changes])
  const grid = useRef<HTMLDivElement | null>(null)
  const start = useRef(0)
  const [sizes, setSizes] = useState<Sizes>(loadSizes)
  const [total, setTotal] = useState(1440)
  useEffect(() => {
    const el = grid.current
    if (!el) return
    const read = () => setTotal(el.getBoundingClientRect().width || 1440)
    read()
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read)
    ro?.observe(el)
    return () => ro?.disconnect()
  }, [])
  const fitted = fit(sizes, total)
  const change = (next: Sizes) => { setSizes(next); saveSizes(next) }
  const move = (side: 'left' | 'right', from: number, delta: number) => change(dragged(fitted, side, from, delta, total))
  const reset = (side: 'left' | 'right') => change({ ...fitted, [side]: DEFAULTS[side] })
  useEffect(() => { if (selected !== '' && !stillThere) setSelected('') }, [selected, stillThere]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="ws-grid" data-testid="ws-panels" ref={grid} style={{ gridTemplateColumns: columns(fitted) }}>
      <BranchPanel cmd={cmd} pulls={pulls} focusPulls={pullsFocus} view={view} path={path} ask={ask} onChanged={onChanged} onJump={setSelected} />
      <Splitter side="left" label="panels.left" value={fitted.left} min={LIMITS.left.min} max={LIMITS.left.max} onStart={() => { start.current = fitted.left }} onDrag={(d) => move('left', start.current, d)} onKey={(d) => move('left', fitted.left, d)} onReset={() => reset('left')} />
      {file !== '' ? <DiffPanel path={path} ask={ask} commit={stillThere ? selected : ''} file={file} stamp={stillThere ? '' : `${view.head}|${view.changes.map((c) => `${c.path}${c.code}${c.x}${c.y}`).join(',')}`} onClose={() => openFile('', '')} onCommit={setSelected} view={view} side={stillThere ? '' : side} canRevert={!stillThere && view.operation === '' && side === 'unstaged' && view.changes.some((c) => c.path === file && c.y === 'M')} canMove={!stillThere && view.operation === '' && view.changes.some((c) => c.path === file && (side === 'unstaged' ? c.y === 'M' : side === 'staged' && c.x === 'M'))} onChanged={onChanged} onNotice={onNotice} /> : <HistoryPanel commits={view.commits} width={view.width} more={view.more} selected={stillThere ? selected : ''} onSelect={setSelected} onMenu={(c, x, y) => { setSelected(c.hash); setMenu({ commit: c, x, y }) }} onMore={onMore} loading={loading} head={view.head} changes={view.changes.length} />}
      <Splitter side="right" label="panels.right" value={fitted.right} min={LIMITS.right.min} max={LIMITS.right.max} onStart={() => { start.current = fitted.right }} onDrag={(d) => move('right', start.current, d)} onKey={(d) => move('right', fitted.right, -d)} onReset={() => reset('right')} />
      <CommitMenu menu={menu} view={view} path={path} github={github} ask={ask} onClose={closeMenu} onChanged={onChanged} onNotice={onNotice} />
      <DetailPanel path={path} ask={ask} commit={stillThere ? selected : ''} view={view} file={file} side={stillThere ? '' : side} github={github} onOpen={openFile} onSelect={setSelected} onBack={() => setSelected('')} onChanged={onChanged} onNotice={onNotice} />
    </div>
  )
}
