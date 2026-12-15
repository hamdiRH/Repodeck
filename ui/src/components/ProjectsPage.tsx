import { useEffect, useMemo, useState } from 'react'
import type { NavItem } from '../nav'
import type { AppState, Project } from '../api/state'
import { EmptyState } from './EmptyState'
import { t, tn } from '../i18n'
import { NO_FILTERS, STATUS_FILTERS, pageButtons, pageOf, tagCounts, visibleProjects, type Filters, type StatusFilter } from '../projects'
import type { ScanResult } from '../scan'
import { useGitStatus } from '../useGitStatus'
import { CloneDialog } from './CloneDialog'
import { ConfirmDialog } from './ConfirmDialog'
import { PageHead } from './Page'
import { ProjectEditDialog } from './ProjectEditDialog'
import { ProjectPanel } from './ProjectPanel'
import { ProjectRow } from './ProjectRow'
import { ScanDialog } from './ScanDialog'
import { doFromHash } from '../dashboard'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
type Props = { item: NavItem; connected: boolean; state: AppState | null; ask: Ask; refresh: () => Promise<void>; hash?: string }

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** The Projects screen: scan, search and filters, and the list with status, account, tags and favourites. */
export function ProjectsPage({ item, connected, state, ask, refresh, hash = ''}: Props) {
  const [scanning, setScanning] = useState(false)
  const [cloning, setCloning] = useState(false)
  const [last, setLast] = useState<ScanResult | null>(null)
  const [filters, setFilters] = useState<Filters>(NO_FILTERS)
  const [editing, setEditing] = useState<Project | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [problem, setProblem] = useState('')
  const [selected, setSelected] = useState('')
  const [page, setPage] = useState(1)
  // The Dashboard's quick actions arrive as #/projects?do=clone or ?do=scan: open that window once, then clear the address.
  const wanted = doFromHash(hash)
  useEffect(() => {
    if (!wanted || !state) return
    if (wanted === 'clone') setCloning(true)
    if (wanted === 'scan') setScanning(true)
    if (typeof history !== 'undefined') history.replaceState(null, '', '#/projects')
  }, [wanted, !!state])
  const status = useGitStatus(state ? state.projects.map((p) => p.path) : null, ask)

  const shown = useMemo(() => (state ? visibleProjects(state, status.git, filters) : []), [state, status.git, filters])
  const tags = useMemo(() => (state ? tagCounts(state) : []), [state])
  const paged = pageOf(shown, page)
  // The panel shows the chosen project; before any choice, or when it is filtered out, the first one of the list.
  const chosen = shown.find((p) => p.path === selected) ?? shown[0] ?? null
  const favCount = state ? state.projects.filter((p) => state.favorites.includes(p.path)).length : 0
  useEffect(() => { setPage(1) }, [filters])
  const count = state ? state.projects.length : 0
  const filtered = filters.query.trim() !== '' || filters.status !== 'all' || filters.favorites || filters.tag !== '' || filters.collection !== ''
  const collection = state?.collections.find((c) => c.id === filters.collection)
  const set = (p: Partial<Filters>) => setFilters({ ...filters, ...p })
  const goPage = (n: number) => setPage(n)

  const toggleFavorite = async (p: Project) => {
    setProblem('')
    try { await ask('favorite', { path: p.path }) } catch (e) { setProblem(reason(e)) } finally { await refresh() }
  }
  /** Saves tags, then collection membership, then the new collection. Reloads even if a step fails. */
  const saveEdit = async (p: Project, tagList: string[], ids: string[], fresh: string) => {
    if (!state) return
    try {
      await ask('set-tags', { path: p.path, tags: tagList })
      for (const c of state.collections) {
        const had = c.paths.includes(p.path)
        const want = ids.includes(c.id)
        if (had !== want) await ask('collection-save', { id: c.id, data: c.name, paths: want ? [...c.paths, p.path] : c.paths.filter((x) => x !== p.path) })
      }
      if (fresh.trim() !== '') await ask('collection-save', { data: fresh, paths: [p.path] })
    } finally {
      await refresh()
    }
  }
  /** An empty id means the project follows the default account. */
  const setAccount = async (p: Project, id: string) => {
    setProblem('')
    try { await ask('assign', { path: p.path, id }) } catch (e) { setProblem(reason(e)) } finally { await refresh() }
  }
  /** The folder was moved: point the project at its new place. Nothing on disk is changed. */
  const locate = async (p: Project, to: string) => {
    setProblem('')
    try { await ask('relocate-project', { path: p.path, to }) } catch (e) { setProblem(t('projects.moved.failed', { reason: reason(e) })) } finally { await refresh() }
  }
  const removeMissing = async (p: Project) => {
    setProblem('')
    try { await ask('remove-project', { path: p.path }) } catch (e) { setProblem(reason(e)) } finally { await refresh() }
  }
  const deleteCollection = async () => {
    try { await ask('collection-delete', { id: filters.collection }) } finally { await refresh() }
    setFilters({ ...filters, collection: '' })
  }

  return (
    <section className="page" aria-labelledby="page-title">
      <PageHead item={item}>
        {state && count > 0 && <span className="muted" data-testid="projects-count">{tn('projects.count', count)}</span>}
        <button type="button" className="btn" data-testid="open-clone" disabled={!state} onClick={() => setCloning(true)}>{t('projects.clone')}</button>
        <button type="button" className="btn-primary" data-testid="open-scan" disabled={!state} onClick={() => setScanning(true)}>{t('projects.scan')}</button>
      </PageHead>
      {!connected && <div className="card" data-testid="projects-offline"><p className="muted">{t('projects.offline')}</p></div>}
      {problem && <p className="bad" role="alert" data-testid="projects-problem">{t('projects.error', { reason: problem })}</p>}

      {state && count === 0 && (
        <EmptyState icon="folder" testid="projects-empty" title={t('projects.empty.title')} body={t('projects.empty.body')}>
          <button type="button" className="btn-primary" data-testid="empty-scan" onClick={() => setScanning(true)}>{t('projects.scan')}</button>
          <button type="button" className="btn" data-testid="empty-clone" onClick={() => setCloning(true)}>{t('projects.clone')}</button>
        </EmptyState>
      )}
      {state && (
        <p className="muted" data-testid="projects-scaninfo">
          <span data-testid="projects-folders">{tn('projects.summary', state.folders.length, { depth: state.scanDepth })}</span>
          {last && <span data-testid="projects-last">{` ${t('projects.lastScan', { added: last.added, total: last.total })}`}</span>}
        </p>
      )}

      {state && count > 0 && (
        <>
          <div className="row chips" role="group" aria-label={t('projects.chips')} data-testid="projects-chips">
            <button type="button" className={!filters.favorites ? 'chipbtn on' : 'chipbtn'} data-testid="filter-all" aria-pressed={!filters.favorites} onClick={() => set({ favorites: false })}>{t('projects.chip.all', { n: count })}</button>
            <button type="button" className={filters.favorites ? 'chipbtn on' : 'chipbtn'} data-testid="filter-favorites" aria-pressed={filters.favorites} onClick={() => set({ favorites: !filters.favorites })}>{t('projects.chip.favorites', { n: favCount })}</button>
          </div>
          <div className="toolbar" data-testid="projects-toolbar">
            <input type="search" className="grow" data-testid="projects-search" aria-label={t('projects.search')} placeholder={t('projects.search.placeholder')} value={filters.query} autoComplete="off" onChange={(e: { target: { value: string } }) => set({ query: e.target.value })} />
            <select data-testid="filter-status" aria-label={t('projects.filter.status')} value={filters.status} onChange={(e: { target: { value: string } }) => set({ status: e.target.value as StatusFilter })}>
              {STATUS_FILTERS.map((f) => <option key={f} value={f}>{t(`projects.filter.${f}`)}</option>)}
            </select>
            <select data-testid="filter-tag" aria-label={t('projects.filter.tag')} value={filters.tag} onChange={(e: { target: { value: string } }) => set({ tag: e.target.value })}>
              <option value="">{t('projects.filter.anyTag')}</option>
              {tags.map((x) => <option key={x.tag} value={x.tag}>{`${x.tag} (${x.count})`}</option>)}
            </select>
            <select data-testid="filter-collection" aria-label={t('projects.filter.collection')} value={filters.collection} onChange={(e: { target: { value: string } }) => set({ collection: e.target.value })}>
              <option value="">{t('projects.filter.anyCollection')}</option>
              {state.collections.map((c) => <option key={c.id} value={c.id}>{`${c.name} (${c.paths.length})`}</option>)}
            </select>
            <button type="button" className="btn" data-testid="projects-refresh" disabled={status.loading} onClick={() => void status.refresh()}>{status.loading ? t('projects.refreshing') : t('projects.refresh')}</button>
          </div>
          <div className="row health-bar">
            <span className="muted" data-testid="projects-shown">{t('projects.shown', { shown: shown.length, total: count })}</span>
            <span className="spacer" />
            {collection && <button type="button" className="btn" data-testid="collection-delete" onClick={() => setDeleting(true)}>{t('collection.delete')}</button>}
            {filtered && <button type="button" className="btn" data-testid="filters-clear" onClick={() => setFilters(NO_FILTERS)}>{t('projects.filter.clear')}</button>}
          </div>
          {status.error && <p className="bad" role="alert" data-testid="status-error">{t('projects.error', { reason: status.error })}</p>}
          {shown.length === 0 && <div className="card" data-testid="projects-nomatch"><p className="muted">{t('projects.noMatch')}</p></div>}
          <div className="projects-grid">
            <div className="plist">
              <ul className="account-list compact" aria-label={t('projects.list')} data-testid="projects-list">
                {paged.items.map((p) => <ProjectRow key={p.path} p={p} state={state} git={status.git[p.path]} loading={status.loading} selected={chosen?.path === p.path} onSelect={() => setSelected(p.path)} onFavorite={() => void toggleFavorite(p)} />)}
              </ul>
              {paged.pages > 1 && (
                <nav className="row pager" aria-label={t('projects.pages')} data-testid="projects-pager">
                  <span className="muted small" data-testid="projects-range">{t('projects.range', { from: paged.from, to: paged.to, total: shown.length })}</span>
                  <span className="spacer" />
                  {pageButtons(paged.page, paged.pages).map((n, i) => n === 0
                    ? <span key={`gap${i}`} className="muted" aria-hidden="true">…</span>
                    : <button key={n} type="button" className={n === paged.page ? 'chipbtn on' : 'chipbtn'} data-testid="projects-page" aria-label={t('projects.page', { n })} aria-current={n === paged.page ? 'page' : undefined} onClick={() => goPage(n)}>{n}</button>)}
                </nav>
              )}
            </div>
            {chosen && <ProjectPanel p={chosen} state={state} git={status.git[chosen.path]} ask={ask} onEdit={() => setEditing(chosen)} onAccount={(id) => void setAccount(chosen, id)} onLocate={(to) => void locate(chosen, to)} onRemove={() => void removeMissing(chosen)} />}
          </div>
        </>
      )}

      {scanning && state && (
        <ScanDialog initialFolders={state.folders} initialDepth={state.scanDepth} ask={ask} onScanned={(r) => { setLast(r); void refresh() }} onClose={() => setScanning(false)} />
      )}
      {cloning && state && <CloneDialog state={state} ask={ask} onCloned={() => void refresh()} onClose={() => setCloning(false)} />}
      {editing && state && <ProjectEditDialog project={editing} state={state} save={(tg, ids, fresh) => saveEdit(editing, tg, ids, fresh)} onClose={() => setEditing(null)} />}
      {deleting && collection && (
        <ConfirmDialog title={t('collection.delete.title', { name: collection.name })} body={t('collection.delete.body')} confirm={t('collection.delete.confirm')} cancel={t('collection.delete.cancel')}
          failed={(r) => t('projects.error', { reason: r })} onConfirm={deleteCollection} onClose={() => setDeleting(false)} />
      )}
    </section>
  )
}
