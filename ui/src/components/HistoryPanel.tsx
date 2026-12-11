import { useEffect, useRef, useState } from 'react'
import { ROW, colorOf, graphLabels, graphWidth, laneX, rowSegments, scrollToRow, visibleRange, wipPiece, NODE_RADIUS } from '../graph'
import { COL_LIMITS, DEFAULT_COLS, fitCols, graphColumn, loadCols, saveCols, setWidth, template, type ColKey, type Cols } from '../histcols'
import { ColGrip } from './ColGrip'
import { GraphNode } from './GraphNode'
import { LabelChip } from './LabelChip'
import { t, tn } from '../i18n'
import { ago, shortHash, type Commit } from '../workspace'

type Props = { commits: Commit[]; width: number; more: boolean; selected: string; onSelect: (hash: string) => void; onMenu: (c: Commit, x: number, y: number) => void; onMore: () => void; loading: boolean; head: string; changes: number }

export const when = (iso: string, now: number): string => {
  const a = ago(iso, now)
  if (a.key === 'now') return t('ws.ago.now')
  if (a.key === 'date') return iso.slice(0, 10)
  return tn(`ws.ago.${a.key}`, a.n)
}

/** The history with its graph. Only the rows on screen are built, so ten thousand commits scroll smoothly. */
export function HistoryPanel({ commits, width, more, selected, onSelect, onMenu, onMore, loading, head, changes }: Props) {
  const box = useRef<HTMLDivElement | null>(null)
  const [top, setTop] = useState(0)
  const [view, setView] = useState(600)
  const [chosen, setChosen] = useState<Cols>(loadCols)
  const [total, setTotal] = useState(900)
  const startW = useRef(0)
  const natural = graphWidth(width)
  const sized = fitCols(chosen, natural, total)
  const gw = graphColumn(sized, natural)
  const cols = template(sized, natural)
  useEffect(() => { saveCols(chosen) }, [chosen])
  const wip = changes > 0
  const off = wip ? 1 : 0
  const count = commits.length + off
  const headIdx = commits.findIndex((c) => c.hash === head)
  const headCol = headIdx >= 0 ? commits[headIdx]!.col : 0
  const { start, end } = visibleRange(top, view, count)
  const widthOf = (k: ColKey): number => (k === 'graph' ? gw : sized[k])
  const grip = (k: ColKey, label: 'ws.col.resize.labels' | 'ws.col.resize.graph' | 'ws.col.resize.date', sign: 1 | -1) => (
    <ColGrip id={k} label={label} value={widthOf(k)} min={COL_LIMITS[k].min} max={COL_LIMITS[k].max}
      onStart={() => { startW.current = widthOf(k) }}
      onDrag={(d) => { const next = setWidth(sized, k, startW.current + sign * d); setChosen(next) }}
      onKey={(d) => { const next = setWidth(sized, k, widthOf(k) + sign * d); setChosen(next); saveCols(next) }}
      onReset={() => { const next = { ...sized, [k]: DEFAULT_COLS[k] } as Cols; setChosen(next); saveCols(next) }} />
  )
  const now = Date.now()

  useEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => { setView(el.clientHeight || 600); setTotal(el.clientWidth || 900) }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  // a commit chosen from outside (a branch or pull request in the left column) is brought into view
  useEffect(() => {
    const el = box.current
    const i = commits.findIndex((c) => c.hash === selected) + off
    if (!el || i < off) return
    const next = scrollToRow(i, el.scrollTop, el.clientHeight || view)
    if (next !== el.scrollTop) el.scrollTop = next
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected])

  const move = (delta: number) => {
    if (count === 0) return
    const i = selected === '' ? (wip ? 0 : -1) : commits.findIndex((c) => c.hash === selected) + off
    const next = Math.min(count - 1, Math.max(0, i < 0 ? 0 : i + delta))
    const c = commits[next - off]
    if (next < off) onSelect('')
    else if (c) onSelect(c.hash)
    else return
    const el = box.current
    if (el) el.scrollTop = scrollToRow(next, el.scrollTop, el.clientHeight || view)
  }

  return (
    <div className="card ws-history" aria-label={t('ws.history')}>
      <div className="ws-cols lbl" style={{ gridTemplateColumns: cols }}><div className="col-head">{t('ws.col.labels')}{grip('labels', 'ws.col.resize.labels', 1)}</div><div className="col-head">{t('ws.col.graph')}{grip('graph', 'ws.col.resize.graph', 1)}</div><div className="col-head">{t('ws.col.message')}{grip('date', 'ws.col.resize.date', -1)}</div><div className="col-head">{t('ws.col.date')}</div></div>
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
        <ul className="ws-commits" data-testid="ws-commits" style={{ height: count * ROW, position: 'relative' }}>
          {wip && start === 0 && (
            <li className={selected === '' ? 'ws-commit ws-wip on' : 'ws-commit ws-wip'} data-testid="ws-wip" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: ROW }}>
              <button type="button" className="ws-commit-btn" style={{ gridTemplateColumns: cols }} aria-pressed={selected === ''} onClick={() => onSelect('')}>
                <span className="ws-labels"><span className="chip small" data-testid="ws-wip-chip">{t('ws.wip')}</span></span>
                <svg className="ws-lane" width={gw} height={ROW} viewBox={`0 0 ${gw} ${ROW}`} aria-hidden="true">
                  <path d={`M${laneX(headCol, width)} ${ROW / 2}V${ROW}`} fill="none" stroke={colorOf(headCol)} strokeWidth="2.5" strokeDasharray="3 4" strokeLinecap="round" />
                  <circle cx={laneX(headCol, width)} cy={ROW / 2} r={NODE_RADIUS - 2} fill="var(--surface)" stroke={colorOf(headCol)} strokeWidth="2.5" strokeDasharray="3 3" data-testid="wip-node" />
                </svg>
                <span className="row"><span className="ws-subject" data-testid="ws-wip-text">{tn('ws.wip.n', changes)}</span></span>
                <span className="muted small ws-cell" />
              </button>
            </li>
          )}
          {commits.slice(Math.max(0, start - off), Math.max(0, end - off)).map((c, k) => {
            const idx = Math.max(0, start - off) + k
            const i = idx + off
            const piece = wip ? wipPiece(i, headIdx >= 0 ? headIdx + off : -1) : null
            const labels = graphLabels(c.refs)
            const on = c.hash === selected
            return (
              <li key={c.hash} className={on ? 'ws-commit on' : 'ws-commit'} data-testid="ws-commit" data-hash={c.hash} data-index={i} style={{ position: 'absolute', top: i * ROW, left: 0, right: 0, height: ROW }}>
                <button type="button" className="ws-commit-btn" style={{ gridTemplateColumns: cols }} aria-pressed={on} onClick={() => onSelect(c.hash)} onContextMenu={(e: { preventDefault: () => void; clientX: number; clientY: number; currentTarget: { getBoundingClientRect: () => { left: number; top: number; height: number } } }) => { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); onMenu(c, e.clientX > 0 || e.clientY > 0 ? e.clientX : r.left + 40, e.clientX > 0 || e.clientY > 0 ? e.clientY : r.top + r.height) }}>
                  <span className="ws-labels" data-testid="ws-labels">{labels.map((x) => <LabelChip key={`${x.kind}:${x.name}`} label={x} />)}</span>
                  <svg className="ws-lane" width={gw} height={ROW} viewBox={`0 0 ${gw} ${ROW}`} aria-hidden="true">
                    {rowSegments(c.lines, width).map((s, n) => <path key={n} d={s.d} fill="none" stroke={s.color} strokeWidth="2.5" strokeLinecap="round" />)}
                    {piece && <path d={`M${laneX(headCol, width)} ${piece.y1}V${piece.y2}`} fill="none" stroke={colorOf(headCol)} strokeWidth="2.5" strokeDasharray="3 4" strokeLinecap="round" data-testid="wip-line" />}
                    <GraphNode id={shortHash(c.hash)} x={laneX(c.col, width)} y={ROW / 2} lanes={width} col={c.col} author={c.author} email={c.email} head={c.hash === head} />
                  </svg>
                  <span className="row"><span className="ws-subject" title={`${c.subject} (${c.author})`}>{c.subject}</span></span>
                  <span className="muted small ws-cell" title={c.date}>{when(c.date, now)}</span>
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
