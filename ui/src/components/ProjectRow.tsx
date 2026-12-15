import type { AppState, Project } from '../api/state'
import { t, tn } from '../i18n'
import { statusOf, tileColor, tileLetter, type GitInfo } from '../projects'

/** One compact row of the Projects list (board: Projects). Click it to see the project in the panel on the right. */
export function ProjectRow({ p, state, git, loading, selected, onSelect, onFavorite }: { p: Project; state: AppState; git: GitInfo | undefined; loading: boolean; selected: boolean; onSelect: () => void; onFavorite: () => void }) {
  const fav = state.favorites.includes(p.path)
  const kind = statusOf(p, git)
  const tags = state.tags[p.path] ?? []
  const cols = state.collections.filter((c) => c.paths.includes(p.path))
  const chips = [...tags.map((x) => ({ k: 't:' + x, name: x, id: 'project-tag', alt: false })), ...cols.map((c) => ({ k: 'c:' + c.id, name: c.name, id: 'project-collection', alt: true }))]
  const text =
    kind === 'changed' ? t('status.changed', { n: git?.changed ?? 0 })
    : kind === 'behind' ? t('status.behind', { n: git?.behind ?? 0 })
    : kind === 'ahead' ? t('status.ahead', { n: git?.ahead ?? 0 })
    : kind === 'unknown' ? t('status.unknown')
    : t(`status.${kind}`)
  const tone = kind === 'clean' ? 'ok' : kind === 'missing' || kind === 'error' ? 'bad' : kind === 'unknown' ? 'muted' : 'warn'
  return (
    <li className={selected ? 'card project on' : 'card project'} data-testid="project-row" data-path={p.path} data-status={kind} data-loading={loading && kind === 'unknown'} data-selected={selected}>
      <button type="button" className="prow" data-testid="project-select" aria-pressed={selected} aria-label={t('projects.select', { name: p.name })} onClick={onSelect}>
        <span className="ptile" style={{ background: tileColor(p, state) }} aria-hidden="true">{tileLetter(p.name)}</span>
        <span className="pr-main">
          <strong data-testid="project-name">{p.name}</strong>
          <span className="muted mono small pr-sub" title={p.path}>{p.github || p.path}</span>
        </span>
        <span className="pr-tags">
          {chips.slice(0, 3).map((c) => <span key={c.k} className={c.alt ? 'chip alt' : 'chip'} data-testid={c.id}>{c.name}</span>)}
          {chips.length > 3 && <span className="chip" title={chips.slice(3).map((c) => c.name).join(', ')}>{`+${chips.length - 3}`}</span>}
        </span>
        <span className="pr-branch mono small" data-testid="project-branch">{git?.branch ?? ''}</span>
        {p.warnings.length > 0 && <span className="pill warn" data-testid="project-warnings" title={p.warnings.join('\n')}>{tn('projects.warning', p.warnings.length)}</span>}
        <span className={tone === 'muted' ? 'pill quiet pr-status' : `pill ${tone} pr-status`} data-testid="project-status">{text}</span>
      </button>
      <button type="button" className={fav ? 'star on' : 'star'} data-testid="favorite" aria-pressed={fav} aria-label={t(fav ? 'projects.favorite.remove' : 'projects.favorite.add', { name: p.name })} onClick={onFavorite}>{fav ? '★' : '☆'}</button>
    </li>
  )
}
