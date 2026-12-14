import { useEffect, useMemo, useState } from 'react'
import type { NavItem } from '../nav'
import type { AppState, Project } from '../api/state'
import { EmptyState } from './EmptyState'
import { t, tn } from '../i18n'
import { NO_FILTERS, STATUS_FILTERS, accountLabelOf, statusOf, tagCounts, visibleProjects, type Filters, type GitInfo, type StatusFilter } from '../projects'
import type { ScanResult } from '../scan'
import { useGitStatus } from '../useGitStatus'
import { workspaceHash } from '../workspace'
import { betterAccount, accountName } from '../clone'
import { BrowseButton } from './BrowseDialog'
import { CloneDialog } from './CloneDialog'
import { ConfirmDialog } from './ConfirmDialog'
import { PageHead } from './Page'
import { ProjectEditDialog } from './ProjectEditDialog'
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
  const count = state ? state.projects.length : 0
  const filtered = filters.query.trim() !== '' || filters.status !== 'all' || filters.favorites || filters.tag !== '' || filters.collection !== ''
  const collection = state?.collections.find((c) => c.id === filters.collection)
  const set = (p: Partial<Filters>) => setFilters({ ...filters, ...p })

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
            <label className="check"><input type="checkbox" data-testid="filter-favorites" checked={filters.favorites} onChange={(e: { target: { checked: boolean } }) => set({ favorites: e.target.checked })} /><span>{t('projects.filter.favorites')}</span></label>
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
          <ul className="account-list" aria-label={t('projects.list')} data-testid="projects-list">
            {shown.map((p) => <ProjectRow key={p.path} p={p} state={state} git={status.git[p.path]} loading={status.loading} onFavorite={() => void toggleFavorite(p)} onEdit={() => setEditing(p)} onAccount={(id) => void setAccount(p, id)} onLocate={(to) => void locate(p, to)} onRemove={() => void removeMissing(p)} ask={ask} />)}
          </ul>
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

function ProjectRow({ p, state, git, loading, onFavorite, onEdit, onAccount, onLocate, onRemove, ask }: { p: Project; ask: Ask; onLocate: (to: string) => void; onRemove: () => void; state: AppState; git: GitInfo | undefined; loading: boolean; onFavorite: () => void; onEdit: () => void; onAccount: (id: string) => void }) {
  const fav = state.favorites.includes(p.path)
  const kind = statusOf(p, git)
  const acct = accountLabelOf(p, state)
  const better = betterAccount(p, state)
  const tags = state.tags[p.path] ?? []
  const cols = state.collections.filter((c) => c.paths.includes(p.path))
  const text =
    kind === 'changed' ? t('status.changed', { n: git?.changed ?? 0 })
    : kind === 'behind' ? t('status.behind', { n: git?.behind ?? 0 })
    : kind === 'ahead' ? t('status.ahead', { n: git?.ahead ?? 0 })
    : kind === 'unknown' ? t('status.unknown')
    : t(`status.${kind}`)
  const tone = kind === 'clean' ? 'ok' : kind === 'missing' || kind === 'error' ? 'bad' : kind === 'unknown' ? 'muted' : 'warn'
  return (
    <li className="card project" data-testid="project-row" data-path={p.path} data-status={kind} data-loading={loading && kind === 'unknown'}>
      <button type="button" className={fav ? 'star on' : 'star'} data-testid="favorite" aria-pressed={fav} aria-label={t(fav ? 'projects.favorite.remove' : 'projects.favorite.add', { name: p.name })} onClick={onFavorite}>{fav ? '★' : '☆'}</button>
      <div className="account-main">
        <strong data-testid="project-name">{p.name}</strong>
        <span className="muted mono">{p.github || p.path}</span>
        <span className="muted mono small" title={p.path}>{p.path}</span>
        {(tags.length > 0 || cols.length > 0) && (
          <div className="row">
            {tags.map((x) => <span key={x} className="chip" data-testid="project-tag">{x}</span>)}
            {cols.map((c) => <span key={c.id} className="chip alt" data-testid="project-collection">{c.name}</span>)}
          </div>
        )}
      </div>
      <span className="spacer" />
      {p.missing ? (
        <div className="project-moved" data-testid="project-moved">
          <span className="pill bad" data-testid="project-status">{text}</span>
          <strong className="warn">{t('projects.moved.title')}</strong>
          <p className="muted small">{t('projects.moved.body')}</p>
          <div className="row">
            <BrowseButton mode="folder" start={p.path} ask={ask} testid="project-locate" label={t('projects.moved.locate.aria', { name: p.name })} text={t('projects.moved.locate')} onPick={onLocate} />
            <button type="button" className="btn" data-testid="project-remove-missing" aria-label={t('projects.moved.remove.aria', { name: p.name })} onClick={onRemove}>{t('projects.moved.remove')}</button>
          </div>
          <button type="button" className="btn small" data-testid="project-edit" aria-label={t('projects.edit.aria', { name: p.name })} onClick={onEdit}>{t('projects.edit')}</button>
        </div>
      ) : (
      <div className="account-side">
        <div className="row">
          {git?.branch && <span className="chip mono" data-testid="project-branch">{git.branch}</span>}
          <span className={tone === 'muted' ? 'muted' : `pill ${tone}`} data-testid="project-status">{text}</span>
        </div>
        <div className="row">
          <span className="muted" data-testid="project-account">{acct.label ? (acct.isDefault ? t('projects.account.default', { label: acct.label }) : acct.label) : t('projects.account.none')}</span>
          {p.warnings.length > 0 && <span className="pill warn" data-testid="project-warnings" title={p.warnings.join('\n')}>{tn('projects.warning', p.warnings.length)}</span>}
        </div>
        <select data-testid="project-account-select" aria-label={t('projects.account.change', { name: p.name })} value={p.account} disabled={p.missing} onChange={(e: { target: { value: string } }) => onAccount(e.target.value)}>
          <option value="">{t('projects.account.follow', { label: state.accounts.find((a) => a.id === state.defaultAccount) ? accountName(state.accounts.find((a) => a.id === state.defaultAccount)!) : '-' })}</option>
          {state.accounts.map((a) => <option key={a.id} value={a.id}>{accountName(a)}</option>)}
        </select>
        {better && !p.missing && (
          <div className="row" data-testid="project-better">
            <small className="warn">{t('projects.account.hint', { owner: p.github.split('/')[0] ?? '', label: acct.label || '-' })}</small>
            <button type="button" className="btn" data-testid="project-use-better" aria-label={t('projects.account.use.aria', { label: accountName(better), name: p.name })} onClick={() => onAccount(better.id)}>{t('projects.account.use', { label: accountName(better) })}</button>
          </div>
        )}
        {!p.missing && <a className="btn" data-testid="project-workspace" href={workspaceHash(p.path)} aria-label={t('projects.workspace.aria', { name: p.name })}>{t('projects.workspace')}</a>}
        <button type="button" className="btn" data-testid="project-edit" aria-label={t('projects.edit.aria', { name: p.name })} onClick={onEdit}>{t('projects.edit')}</button>
      </div>
      )}
    </li>
  )
}
