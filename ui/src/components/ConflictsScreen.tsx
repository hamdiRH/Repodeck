import { useEffect, useMemo, useRef, useState } from 'react'
import { t, tn } from '../i18n'
import { buildResult, conflictFiles, continueKey, readyKey, hasMarkers, lines, nextUndecided, opKey, parseConflictText, region, sides, undecided, type Line, type Parsed, type Pick } from '../conflicts'
import { writeGit, type Outcome } from '../recover'
import type { WorkView } from '../workspace'
import { ProblemText, type NoticeData } from './Notice'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
type Props = { view: WorkView; path: string; ask: Ask; onChanged: () => void; onNotice: (n: NoticeData) => void; onShowWorkspace: () => void }
type FileData = { text: string; binary: boolean; large: boolean; ours: boolean; theirs: boolean }
type Load = { kind: 'loading' } | { kind: 'failed'; reason: string } | { kind: 'ready'; data: FileData; parsed: Parsed | null }

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e))
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

function parseFile(raw: Record<string, unknown>): FileData {
  const c = (raw.conflict && typeof raw.conflict === 'object' ? raw.conflict : {}) as Record<string, unknown>
  return { text: str(c.text), binary: c.binary === true, large: c.large === true, ours: c.ours === true, theirs: c.theirs === true }
}

/** The screen that takes over the workspace while a merge, rebase, cherry-pick or revert waits for the user (board: Conflicts). */
export function ConflictsScreen({ view, path, ask, onChanged, onNotice, onShowWorkspace }: Props) {
  const op = view.operation
  const files = conflictFiles(view)
  const [solved, setSolved] = useState<string[]>([])
  const [file, setFile] = useState('')
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [picks, setPicks] = useState<(Pick | undefined)[]>([])
  const [idx, setIdx] = useState(0)
  const [hand, setHand] = useState<string | null>(null) // the text while editing by hand
  const [busy, setBusy] = useState(false)
  const [fail, setFail] = useState<Outcome | null>(null)
  const [abort, setAbort] = useState(false)
  const alive = useRef(true)
  const run = useRef(0)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  // the file being worked on: the chosen one if it is still in conflict, else the first one left
  const current = files.some((f) => f.path === file) ? file : files[0]?.path ?? ''
  useEffect(() => {
    setPicks([]); setIdx(0); setHand(null); setFail(null)
    if (current === '') return
    const mine = ++run.current
    setLoad({ kind: 'loading' })
    ask('git-query', { path, git: { op: 'conflict', file: current } })
      .then((r) => { if (alive.current && mine === run.current) { const data = parseFile(r); setLoad({ kind: 'ready', data, parsed: parseConflictText(data.text) }) } })
      .catch((e) => { if (alive.current && mine === run.current) setLoad({ kind: 'failed', reason: reason(e) }) })
  }, [current, path]) // eslint-disable-line react-hooks/exhaustive-deps

  const parsed = load.kind === 'ready' ? load.parsed : null
  const all = useMemo(() => (parsed ? { mine: lines(parsed, 'mine', picks, op), theirs: lines(parsed, 'theirs', picks, op), result: lines(parsed, 'result', picks, op) } : null), [parsed, picks, op])
  const resultText = parsed ? buildResult(parsed, picks, op) : ''
  const finalText = hand ?? resultText
  const left = files.length
  const pick = (how: Pick) => {
    if (!parsed) return
    const next = [...picks]
    next[idx] = how
    setPicks(next)
    setIdx(nextUndecided(parsed, next, idx))
  }
  const write = async (action: string, git: Record<string, unknown>, then?: (o: Outcome) => void) => {
    setBusy(true)
    setFail(null)
    const o = await writeGit(ask, action, path, view, git)
    if (!alive.current) return
    setBusy(false)
    if (then) then(o)
    else if (!o.ok) setFail(o)
  }
  const solve = (git: Record<string, unknown>) => void write('git-do', { op: 'resolve', file: current, ...git }, (o) => {
    if (o.ok) { setSolved((s) => (s.includes(current) ? s : [...s, current])); onChanged() } else setFail(o)
  })
  const proceed = () => void write('git-branch', { op: 'continue' }, (o) => {
    if (o.ok) { onNotice({ tone: o.message.startsWith('Conflicts found') ? 'warn' : 'good', text: o.message, problem: null }); onChanged() } else setFail(o)
  })
  const doAbort = () => void write('git-sync', { op: 'abort' }, (o) => {
    setAbort(false)
    if (o.ok) { onNotice({ tone: 'good', text: o.message, problem: null }); onChanged() } else setFail(o)
  })

  const hunk = parsed ? parsed.segs.filter((s) => s.kind === 'conflict')[idx] : undefined
  const names = hunk && hunk.kind === 'conflict' ? sides(hunk, op) : null
  const done = parsed ? parsed.count - undecided(parsed, picks).length : 0
  const noMarkers = load.kind === 'ready' && !parsed
  const canSolve = !busy && load.kind === 'ready' && (parsed ? !hasMarkers(finalText) : false)

  return (
    <div className="conflicts" data-testid="conflicts" data-operation={op}>
      <div className="row">
        <div className="warn-bar grow" role="status" data-testid="conflicts-banner">
          <strong>⚠</strong> {t(opKey(op, 'banner'), { branch: view.branch, n: left, solved: solved.length })}
        </div>
        <button type="button" className="btn" data-testid="conflicts-hide" onClick={onShowWorkspace}>{t('conflicts.workspace')}</button>
        <button type="button" className="btn" data-testid="conflicts-abort" disabled={busy} onClick={() => setAbort(true)}>{t(opKey(op, 'abort'))}</button>
        <button type="button" className="btn-primary" data-testid="conflicts-continue" disabled={busy || left > 0} onClick={proceed}>{left > 0 ? tn(continueKey(op), left) : t(readyKey(op))}</button>
      </div>
      {fail && !fail.ok && (fail.problem ? <div className="card" role="alert" data-testid="conflicts-fail"><ProblemText p={fail.problem} /></div> : <p className="bad" role="alert" data-testid="conflicts-fail">{t('branch.failed', { reason: fail.reason })}</p>)}

      <div className="conflicts-grid">
        <aside className="card" aria-label={t('conflicts.files')}>
          <div className="lbl">{t('conflicts.files.n', { n: files.length + solved.filter((s) => !files.some((f) => f.path === s)).length })}</div>
          <ul className="ws-list" data-testid="conflicts-files">
            {files.map((f) => (
              <li key={f.path} className={f.path === current ? 'on' : ''} data-testid="conflicts-file" data-state="conflict">
                <button type="button" className="ws-file" aria-pressed={f.path === current} disabled={busy} onClick={() => setFile(f.path)}>
                  <span className="mono small grow">{f.path}</span>
                  <span className="pill bad small">{t('conflicts.state.conflict')}</span>
                </button>
              </li>
            ))}
            {solved.filter((s) => !files.some((f) => f.path === s)).map((p) => (
              <li key={p} data-testid="conflicts-file" data-state="solved">
                <span className="ws-file"><span className="mono small grow">{p}</span><span className="pill ok small">{t('conflicts.state.solved')}</span></span>
              </li>
            ))}
          </ul>
          <small className="muted" data-testid="conflicts-mine-note">{t('conflicts.mine.note')}</small>
        </aside>

        <div className="conflicts-main">
          {current === '' && <div className="card" data-testid="conflicts-none"><p>{t('conflicts.none')}</p></div>}
          {current !== '' && (
            <>
              <div className="row">
                <h2 className="grow mono" data-testid="conflicts-file-name">{current}</h2>
                {parsed && <span className="muted" data-testid="conflicts-counter">{t('conflicts.counter', { k: idx + 1, n: parsed.count })}</span>}
                {parsed && parsed.count > 1 && (
                  <>
                    <button type="button" className="btn sm" data-testid="conflicts-prev" disabled={idx === 0} onClick={() => setIdx(idx - 1)}>{t('conflicts.prev')}</button>
                    <button type="button" className="btn sm" data-testid="conflicts-next" disabled={idx >= parsed.count - 1} onClick={() => setIdx(idx + 1)}>{t('conflicts.next')}</button>
                  </>
                )}
                {parsed && hand === null && (
                  <>
                    <button type="button" className="btn sm" data-testid="keep-mine" aria-pressed={picks[idx] === 'mine'} disabled={busy} onClick={() => pick('mine')}>{t('conflicts.keep.mine')}</button>
                    <button type="button" className="btn sm" data-testid="keep-theirs" aria-pressed={picks[idx] === 'theirs'} disabled={busy} onClick={() => pick('theirs')}>{t('conflicts.keep.theirs')}</button>
                    <button type="button" className="btn sm" data-testid="keep-both" aria-pressed={picks[idx] === 'both'} disabled={busy} onClick={() => pick('both')}>{t('conflicts.keep.both')}</button>
                  </>
                )}
                {parsed && <button type="button" className="btn sm" data-testid="edit-hand" aria-pressed={hand !== null} disabled={busy} onClick={() => setHand(hand === null ? resultText : null)}>{hand === null ? t('conflicts.edit') : t('conflicts.edit.stop')}</button>}
              </div>

              {load.kind === 'loading' && <p className="muted" role="status" data-testid="conflicts-loading">{t('ws.loading')}</p>}
              {load.kind === 'failed' && <p className="bad" role="alert" data-testid="conflicts-error">{t('ws.error', { reason: load.reason })}</p>}

              {load.kind === 'ready' && parsed && all && (
                <>
                  <div className="conflicts-two">
                    <Pane title={t('conflicts.mine')} sub={t('conflicts.mine.sub', { branch: view.branch })} tone="info" lines={region(all.mine, idx)} hunk={idx} testid="pane-mine" />
                    <Pane title={t('conflicts.theirs')} sub={names?.theirsName ? t('conflicts.theirs.sub', { name: names.theirsName }) : t('conflicts.theirs.sub.none')} tone="warn" lines={region(all.theirs, idx)} hunk={idx} testid="pane-theirs" />
                  </div>
                  <div className="card pane" data-testid="pane-result">
                    <div className="row pane-head">
                      <span className="pill ok">{t('conflicts.result')}</span>
                      <span className="muted small grow">{t('conflicts.result.sub', { done, n: parsed.count })}</span>
                      <button type="button" className="btn-primary sm" data-testid="mark-solved" disabled={!canSolve} title={canSolve ? '' : t('conflicts.mark.wait')} onClick={() => solve({ mode: 'text', body: finalText })}>{busy ? t('commit.working') : t('conflicts.mark')}</button>
                    </div>
                    {hand === null
                      ? <Code lines={region(all.result, idx)} hunk={idx} />
                      : <textarea className="ws-input mono conflicts-hand" data-testid="hand-text" aria-label={t('conflicts.edit.aria')} spellCheck={false} value={hand} rows={14} onChange={(e: { target: { value: string } }) => setHand(e.target.value)} />}
                    {hasMarkers(finalText) && <small className="warn" data-testid="markers-left">{hand === null ? t('conflicts.left', { n: parsed.count - done }) : t('conflicts.markers.hand')}</small>}
                  </div>
                </>
              )}

              {noMarkers && (
                <div className="card" data-testid="conflicts-whole">
                  <p className="muted">{load.data.binary ? t('conflicts.binary') : load.data.large ? t('conflicts.large') : !load.data.ours ? t('conflicts.deleted.mine') : !load.data.theirs ? t('conflicts.deleted.theirs') : t('conflicts.nomarkers')}</p>
                </div>
              )}
              <div className="row" data-testid="conflicts-whole-actions">
                <span className="muted small grow">{t('conflicts.whole')}</span>
                <button type="button" className="btn sm" data-testid="whole-mine" disabled={busy || load.kind !== 'ready'} onClick={() => solve({ mode: 'mine' })}>{t('conflicts.whole.mine')}</button>
                <button type="button" className="btn sm" data-testid="whole-theirs" disabled={busy || load.kind !== 'ready'} onClick={() => solve({ mode: 'other' })}>{t('conflicts.whole.theirs')}</button>
                {noMarkers && <button type="button" className="btn sm" data-testid="whole-mark" disabled={busy} onClick={() => solve({ mode: 'mark' })}>{t('conflicts.mark')}</button>}
              </div>
            </>
          )}
        </div>
      </div>

      {abort && (
        <div className="modal-backdrop">
          <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="abort-title" data-testid="abort-dialog">
            <h2 id="abort-title" className="modal-title">{t(opKey(op, 'abort'))}</h2>
            <p className="muted">{t('conflicts.abort.body')}</p>
            <div className="modal-foot">
              <span className="spacer" />
              <button type="button" className="btn" data-testid="abort-cancel" autoFocus disabled={busy} onClick={() => setAbort(false)}>{t('conflicts.abort.keep')}</button>
              <button type="button" className="btn-danger" data-testid="abort-go" disabled={busy} onClick={doAbort}>{busy ? t('commit.working') : t(opKey(op, 'abort'))}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function Code({ lines: rows, hunk }: { lines: Line[]; hunk: number }) {
  return (
    <div className="code" role="region" aria-label={t('conflicts.code')}>
      {rows.map((l) => (
        <div key={l.n} className={l.hunk === hunk ? 'ln hot' : 'ln'}><i>{l.n}</i><span>{l.text}</span></div>
      ))}
    </div>
  )
}

function Pane({ title, sub, tone, lines: rows, hunk, testid }: { title: string; sub: string; tone: 'info' | 'warn'; lines: Line[]; hunk: number; testid: string }) {
  return (
    <div className="card pane" data-testid={testid}>
      <div className="row pane-head"><span className={`pill ${tone}`}>{title}</span><span className="muted small">{sub}</span></div>
      <Code lines={rows} hunk={hunk} />
    </div>
  )
}
