import { useEffect, useRef, useState } from 'react'
import { ROW, graphLabels, graphWidth, laneX, rowSegments, scrollToRow, visibleRange } from '../graph'
import { GraphNode } from './GraphNode'
import { LabelChip } from './LabelChip'
import { t, tn } from '../i18n'
import { ago, shortHash, type Commit } from '../workspace'

type Props = { commits: Commit[]; width: number; more: boolean; selected: string; onSelect: (hash: string) => void; onMenu: (c: Commit, x: number, y: number) => void; onMore: () => void; loading: boolean; head: string }

export const when = (iso: string, now: number): string => {
  const a = ago(iso, now)
  if (a.key === 'now') return t('ws.ago.now')
  if (a.key === 'date') return iso.slice(0, 10)
  return tn(`ws.ago.${a.key}`, a.n)
}

/** The history with its graph. Only the rows on screen are built, so ten thousand commits scroll smoothly. */
export function HistoryPanel({ commits, width, more, selected, onSelect, onMenu, onMore, loading, head }: Props) {
  const box = useRef<HTMLDivElement | null>(null)
  const [top, setTop] = useState(0)
  const [view, setView] = useState(600)
  const gw = graphWidth(width)
  const cols = `190px ${gw}px minmax(0, 1fr) 96px 64px`
  const { start, end } = visibleRange(top, view, commits.length)
  const now = Date.now()

  useEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => setView(el.clientHeight || 600)
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  // a commit chosen from outside (a branch or pull request in the left column) is brought into view
  useEffect(() => {
    const el = box.current
    const i = commits.findIndex((c) => c.hash === selected)
    if (!el || i < 0) return
    const next = scrollToRow(i, el.scrollTop, el.clientHeight || view)
    if (next !== el.scrollTop) el.scrollTop = next
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected])

  const move = (delta: number) => {
    if (commits.length === 0) return
    const i = commits.findIndex((c) => c.hash === selected)
    const next = Math.min(commits.length - 1, Math.max(0, i < 0 ? 0 : i + delta))
    const c = commits[next]
    if (!c) return
    onSelect(c.hash)
    const el = box.current
    if (el) el.scrollTop = scrollToRow(next, el.scrollTop, el.clientHeight || view)
  }

  return (
    <div className="card ws-history" aria-label={t('ws.history')}>
      <div className="ws-cols lbl" style={{ gridTemplateColumns: cols }}><div>{t('ws.col.labels')}</div><div>{t('ws.col.graph')}</div><div>{t('ws.col.message')}</div><div>{t('ws.col.date')}</div><div>{t('ws.col.sha')}</div></div>
      {commits.length === 0 && <p className="muted" data-testid="ws-nocommits">{t('ws.noCommits')}</p>}
      <div
        ref={box}
        className="ws-scroll"
        data-testid="ws-scroll"
        tabIndex={0}
        role="group"
        aria-label={t('ws.history.keys')}
        onScroll={(e: { currentTarget: { scrollTop: number } }) => setTop(e.currentTarget.scrollTop)}
        onKeyDown={(e: { key: string; preventDefault: () => void }) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); move(1) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1) }
        }}
      >
        <ul className="ws-commits" data-testid="ws-commits" style={{ height: commits.length * ROW, position: 'relative' }}>
          {commits.slice(start, end).map((c, k) => {
            const i = start + k
            const labels = graphLabels(c.refs)
            const on = c.hash === selected
            return (
              <li key={c.hash} className={on ? 'ws-commit on' : 'ws-commit'} data-testid="ws-commit" data-hash={c.hash} data-index={i} style={{ position: 'absolute', top: i * ROW, left: 0, right: 0, height: ROW }}>
                <button type="button" className="ws-commit-btn" style={{ gridTemplateColumns: cols }} aria-pressed={on} onClick={() => onSelect(c.hash)} onContextMenu={(e: { preventDefault: () => void; clientX: number; clientY: number; currentTarget: { getBoundingClientRect: () => { left: number; top: number; height: number } } }) => { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); onMenu(c, e.clientX > 0 || e.clientY > 0 ? e.clientX : r.left + 40, e.clientX > 0 || e.clientY > 0 ? e.clientY : r.top + r.height) }}>
                  <span className="ws-labels" data-testid="ws-labels">{labels.map((x) => <LabelChip key={`${x.kind}:${x.name}`} label={x} />)}</span>
                  <svg className="ws-lane" width={gw} height={ROW} viewBox={`0 0 ${gw} ${ROW}`} aria-hidden="true">
                    {rowSegments(c.lines, width).map((s, n) => <path key={n} d={s.d} fill="none" stroke={s.color} strokeWidth="2.5" strokeLinecap="round" />)}
                    <GraphNode id={shortHash(c.hash)} x={laneX(c.col, width)} y={ROW / 2} lanes={width} col={c.col} author={c.author} email={c.email} head={c.hash === head} />
                  </svg>
                  <span className="row"><span className="ws-subject" title={`${c.subject} (${c.author})`}>{c.subject}</span></span>
                  <span className="muted small ws-cell" title={c.date}>{when(c.date, now)}</span>
                  <span className="mono small muted ws-cell">{shortHash(c.hash)}</span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>
      {more && (
        <div className="row ws-more">
          <button type="button" className="btn" data-testid="ws-more" disabled={loading} onClick={onMore}>{loading ? t('ws.refreshing') : t('ws.more')}</button>
          <span className="muted small">{t('ws.more.hint', { n: commits.length })}</span>
        </div>
      )}
    </div>
  )
}
