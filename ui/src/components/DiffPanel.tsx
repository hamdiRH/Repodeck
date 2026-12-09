import { useEffect, useMemo, useRef, useState } from 'react'
import { t, tn } from '../i18n'
import { changeStarts, chosenIn, hunkText, isChange, loadMode, pickKey, parseDiff, rowChanged, saveMode, splitChanged, splitRows, stepChange, type DiffMode, type Row } from '../diffview'
import { parseDiffText, shortHash, type WorkView } from '../workspace'
import { writeGit } from '../recover'
import { ConfirmDialog } from './ConfirmDialog'
import { toNotice } from './ToolButtons'
import type { NoticeData } from './Notice'
import { FILE_TABS, type FileTab } from '../filetools'
import { BlameView, FileView, HistoryView } from './FileTools'
import { addPick, changeCount, pickOf, prune, removePick, type PartsMap } from '../parts'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
type Props = { path: string; ask: Ask; commit: string; file: string; stamp: string; onClose: () => void; onCommit: (hash: string) => void; view: WorkView; canRevert: boolean; parts: PartsMap; onParts: (next: (before: PartsMap) => PartsMap) => void; onChanged: () => void; onNotice: (n: NoticeData) => void }
const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** The changes of one file, in the middle of the workspace where the history was (board: Workspace v2, diff view). */
export function DiffPanel({ path, ask, commit, file, stamp, onClose, onCommit, view, canRevert, parts, onParts, onChanged, onNotice }: Props) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [again, setAgain] = useState(0) // bumped after a revert so the diff is read again
  const [asking, setAsking] = useState<{ hunk: number; lines: number[] } | null>(null)
  useEffect(() => { setPicked(new Set()); setAsking(null) }, [file, commit, stamp])
  const [tab, setTab] = useState<FileTab>('diff')
  useEffect(() => { setTab('diff') }, [file, commit])
  const [text, setText] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const [mode, setMode] = useState<DiffMode>(loadMode)
  const [at, setAt] = useState(-1)
  const box = useRef<HTMLDivElement | null>(null)
  const run = useRef(0)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  useEffect(() => {
    const mine = ++run.current
    setErr('')
    setAt(-1)
    ask('git-diff', { path, git: commit ? { hash: commit, file } : { file } })
      .then((r) => { if (alive.current && mine === run.current) setText(parseDiffText(r)) })
      .catch((e) => { if (alive.current && mine === run.current) { setText(null); setErr(reason(e)) } })
  }, [path, commit, file, stamp, again])
  useEffect(() => { setText(null) }, [file, commit])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const parsed = useMemo(() => (text === null ? null : parseDiff(text)), [text])
  const hunkCount = parsed ? Math.max(-1, ...parsed.rows.map((r) => r.hunk)) + 1 : 0
  const totalChanges = parsed ? parsed.rows.filter(isChange).length : 0
  // the file was read again: forget chosen hunks that are gone
  useEffect(() => {
    if (!parsed || !canRevert || commit !== '') return
    const bodies = Array.from({ length: hunkCount }, (_, h) => hunkText(parsed.rows, h))
    onParts((m) => prune(m, file, bodies, totalChanges))
  }, [parsed, canRevert, commit, file])
  const split = useMemo(() => (parsed && mode === 'split' ? splitRows(parsed.rows) : []), [parsed, mode])
  const starts = useMemo(() => (parsed ? (mode === 'split' ? changeStarts(split, splitChanged) : changeStarts(parsed.rows, rowChanged)) : []), [parsed, mode, split])
  const startAt = (i: number) => starts.indexOf(i)

  const choose = (m: DiffMode) => { setMode(m); saveMode(m); setAt(-1) }
  const step = (delta: 1 | -1) => {
    const n = stepChange(at, delta, starts.length)
    if (n < 0) return
    setAt(n)
    box.current?.querySelector(`[data-change="${n}"]`)?.scrollIntoView({ block: 'center' })
  }

  const num = (n: number | null) => <span className="dn" aria-hidden="true">{n ?? ''}</span>
  const togglePick = (r: Row) => setPicked((p) => { const n = new Set(p); const k = pickKey(r); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const hunkTools = (h: number) => {
    const lines = parsed ? chosenIn(parsed.rows, h, picked) : []
    return (
      <span className="hunk-tools">
        {lines.length > 0 && <button type="button" className="btn sm" data-testid="hunk-revert-lines" onClick={() => setAsking({ hunk: h, lines })}>{t('revert.lines', { n: lines.length })}</button>}
        {parsed && (() => {
          const body = hunkText(parsed.rows, h)
          const have = pickOf(parts, file, body)
          return have ? (
            <>
              <span className="pill ok" data-testid="hunk-included">{t('parts.in')}{have.lines.length > 0 ? ` (${have.lines.length}/${changeCount(body)})` : ''}</span>
              <button type="button" className="btn sm" data-testid="hunk-commit-undo" onClick={() => onParts((m) => removePick(m, file, body))}>{t('parts.out')}</button>
            </>
          ) : (
            <>
              {lines.length > 0 && <button type="button" className="btn sm" data-testid="hunk-commit-lines" onClick={() => { onParts((m) => addPick(m, file, body, lines, totalChanges)); setPicked(new Set()) }}>{tn('parts.commit.lines', lines.length)}</button>}
              <button type="button" className="btn sm" data-testid="hunk-commit" onClick={() => onParts((m) => addPick(m, file, body, [], totalChanges))}>{t('parts.commit.hunk')}</button>
            </>
          )
        })()}
        <button type="button" className="btn sm" data-testid="hunk-revert" onClick={() => setAsking({ hunk: h, lines: [] })}>{t('revert.hunk')}</button>
      </span>
    )
  }
  const revert = async () => {
    if (!asking || !parsed) return
    const o = await writeGit(ask, 'git-do', path, view, { op: 'revert-lines', file, body: hunkText(parsed.rows, asking.hunk), lines: asking.lines })
    if (!o.ok) throw new Error(o.reason)
    onNotice(toNotice(o))
    setPicked(new Set())
    setAgain((n) => n + 1)
    onChanged()
  }
  const mark = (r: Row | null) => <span className="dm" aria-hidden="true">{r?.kind === 'add' ? '+' : r?.kind === 'del' ? '-' : ''}</span>
  const unifiedRow = (r: Row, i: number) => {
    const n = startAt(i)
    return (
      <div key={i} className={`dr dl ${r.kind}${n === at && n >= 0 ? ' now' : ''}`} data-change={n >= 0 ? n : undefined} data-testid={r.kind === 'hunk' ? 'diff-hunk' : undefined}>
        {r.kind === 'hunk' ? (
          <span className="dt span hunk-head"><span className="grow hunk-text">{r.text}</span>{canRevert && hunkTools(r.hunk)}</span>
        ) : r.kind === 'note' ? <span className="dt span">{r.text}</span> : (
          <>
            {canRevert && (isChange(r)
              ? <input type="checkbox" className="dpick" data-testid="diff-pick" checked={picked.has(pickKey(r))} aria-label={t('revert.pick', { n: r.new ?? r.old ?? 0 })} onChange={() => togglePick(r)} />
              : <span />)}
            {num(r.old)}{num(r.new)}{mark(r)}<span className="dt">{r.text}</span>
          </>
        )}
      </div>
    )
  }
  const splitRow = (r: ReturnType<typeof splitRows>[number], i: number) => {
    const n = startAt(i)
    if (r.span) return <div key={i} className={`dr dl ${r.span.kind}`} data-testid={r.span.kind === 'hunk' ? 'diff-hunk' : undefined}>{r.span.kind === 'hunk' ? <span className="dt span hunk-head"><span className="grow hunk-text">{r.span.text}</span>{canRevert && hunkTools(r.span.hunk)}</span> : <span className="dt span">{r.span.text}</span>}</div>
    return (
      <div key={i} className={`dr two${n === at && n >= 0 ? ' now' : ''}`} data-change={n >= 0 ? n : undefined}>
        <span className={`dc ${r.left ? r.left.kind === 'del' ? 'dl del' : 'dl ctx' : 'empty'}`}>{num(r.left?.old ?? null)}{mark(r.left)}<span className="dt">{r.left?.text ?? ''}</span></span>
        <span className={`dc ${r.right ? r.right.kind === 'add' ? 'dl add' : 'dl ctx' : 'empty'}`}>{num(r.right?.new ?? null)}{mark(r.right)}<span className="dt">{r.right?.text ?? ''}</span></span>
      </div>
    )
  }

  return (
    <div className="card ws-diffmain" data-testid="ws-diffmain" aria-label={t('diff.title', { file })}>
      <div className="row diff-bar">
        <button type="button" className="btn sm" data-testid="diff-close" onClick={onClose}>{t('diff.close')}</button>
        <div className="grow diff-name">
          <strong className="mono" data-testid="diff-file" title={file}>{file}</strong>
          <span className="muted small">{commit ? t('diff.in.commit', { hash: shortHash(commit) }) : t('diff.in.changes')}</span>
        </div>
        {tab === 'diff' && <div className="row diff-tools" role="group" aria-label={t('diff.tools')}>
          <button type="button" className="btn sm" data-testid="diff-prev" disabled={starts.length === 0} onClick={() => step(-1)}>{t('diff.prev')}</button>
          <span className="muted small diff-count" data-testid="diff-count" role="status">{starts.length === 0 ? t('diff.nochange') : t('diff.count', { n: at < 0 ? 0 : at + 1, total: starts.length })}</span>
          <button type="button" className="btn sm" data-testid="diff-next" disabled={starts.length === 0} onClick={() => step(1)}>{t('diff.next')}</button>
          <div className="seg" role="group" aria-label={t('diff.mode')}>
            <button type="button" className="btn sm" data-testid="diff-unified" aria-pressed={mode === 'unified'} onClick={() => choose('unified')}>{t('diff.unified')}</button>
            <button type="button" className="btn sm" data-testid="diff-split" aria-pressed={mode === 'split'} onClick={() => choose('split')}>{t('diff.split')}</button>
          </div>
        </div>}
      </div>
      <div className="seg tabs" role="tablist" aria-label={t('tabs.aria')}>
        {FILE_TABS.map((x) => <button key={x} type="button" role="tab" className="btn sm" data-testid={`tab-${x}`} aria-selected={tab === x} onClick={() => setTab(x)}>{t(`tabs.${x}`)}</button>)}
      </div>
      {tab === 'file' && <FileView path={path} ask={ask} commit={commit} file={file} stamp={stamp} />}
      {tab === 'blame' && <BlameView path={path} ask={ask} commit={commit} file={file} stamp={stamp} onCommit={onCommit} />}
      {tab === 'history' && <HistoryView path={path} ask={ask} commit={commit} file={file} stamp={stamp} onCommit={onCommit} />}
      {tab === 'diff' && err && <p className="bad" role="alert" data-testid="ws-diff-error">{t('ws.error', { reason: err })}</p>}
      {tab === 'diff' && text === null && !err && <p className="muted small" data-testid="ws-diff-loading">{t('ws.diff.loading')}</p>}
      {tab === 'diff' && parsed && (
        <div className={`ws-diff diff-body ${mode}${canRevert && mode === 'unified' ? ' canrevert' : ''}`} data-testid="ws-diff" data-mode={mode} ref={box} tabIndex={0} aria-label={t('ws.diff.aria', { file })}>
          {parsed.binary && <p className="muted small" data-testid="diff-binary">{t('diff.binary')}</p>}
          {!parsed.binary && parsed.rows.length === 0 && <p className="muted small" data-testid="diff-empty">{t('ws.diff.empty')}</p>}
          {mode === 'unified' ? parsed.rows.map(unifiedRow) : split.map(splitRow)}
          {parsed.cut && <p className="muted small" data-testid="ws-diff-cut">{t('ws.diff.cut')}</p>}
        </div>
      )}
      {asking && (
        <ConfirmDialog title={asking.lines.length > 0 ? t('revert.title.lines', { n: asking.lines.length }) : t('revert.title.hunk')} body={t('revert.body', { file })} confirm={t('revert.go')} cancel={t('branch.cancel')}
          failed={(reason) => t('branch.failed', { reason })} onConfirm={revert} onClose={() => setAsking(null)} />
      )}
    </div>
  )
}
