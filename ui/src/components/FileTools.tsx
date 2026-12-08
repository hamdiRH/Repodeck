import { useEffect, useMemo, useRef, useState } from 'react'
import { t } from '../i18n'
import { blameRows, parseBlame, parseFileLog, parseFileText, textLines, type BlameLine, type FileCommit, type FileText } from '../filetools'
import { shortHash } from '../workspace'
import { when } from './HistoryPanel'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
type Props = { path: string; ask: Ask; commit: string; file: string; stamp: string }
const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** Loads one answer for the file in view. A newer request wins; an error is kept as text. */
function useFileQuery<T>(op: string, { path, ask, commit, file, stamp }: Props, parse: (raw: Record<string, unknown>) => T) {
  const [data, setData] = useState<T | null>(null)
  const [err, setErr] = useState('')
  const run = useRef(0)
  const alive = useRef(true)
  const parseRef = useRef(parse)
  parseRef.current = parse
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => {
    const mine = ++run.current
    setData(null)
    setErr('')
    ask('git-query', { path, git: { op, file, ...(commit ? { hash: commit } : {}) } })
      .then((r) => { if (alive.current && mine === run.current) setData(parseRef.current(r)) })
      .catch((e) => { if (alive.current && mine === run.current) setErr(reason(e)) })
  }, [op, path, commit, file, stamp]) // eslint-disable-line react-hooks/exhaustive-deps
  return { data, err }
}

const Status = ({ err, loading }: { err: string; loading: boolean }) => (
  <>
    {err && <p className="bad" role="alert" data-testid="tool-error">{t('ws.error', { reason: err })}</p>}
    {loading && !err && <p className="muted small" data-testid="tool-loading">{t('ws.diff.loading')}</p>}
  </>
)

/** The whole file as it is in the commit, or in the folder now, with line numbers. */
export function FileView(p: Props) {
  const { data, err } = useFileQuery<FileText>('file-text', p, parseFileText)
  const lines = useMemo(() => (data ? textLines(data.text) : []), [data])
  return (
    <div className="ws-diff diff-body" data-testid="file-view" tabIndex={0} aria-label={t('file.aria', { file: p.file })}>
      <Status err={err} loading={data === null} />
      {data?.binary && <p className="muted small" data-testid="diff-binary">{t('diff.binary')}</p>}
      {data && !data.binary && lines.length === 0 && <p className="muted small" data-testid="file-empty">{t('file.empty')}</p>}
      {lines.map((l, i) => (
        <div key={i} className="fr" data-testid="file-line"><span className="dn" aria-hidden="true">{i + 1}</span><span className="dt">{l}</span></div>
      ))}
      {data?.cut && <p className="muted small" data-testid="ws-diff-cut">{t('ws.diff.cut')}</p>}
    </div>
  )
}

/** Who wrote each line. The first line of a run shows the author, the age and the message. */
export function BlameView(p: Props & { onCommit: (hash: string) => void }) {
  const { data, err } = useFileQuery<{ lines: BlameLine[]; cut: boolean }>('blame', p, parseBlame)
  const rows = useMemo(() => (data ? blameRows(data.lines) : []), [data])
  const now = Date.now()
  return (
    <div className="ws-diff diff-body" data-testid="blame-view" tabIndex={0} aria-label={t('blame.aria', { file: p.file })}>
      <Status err={err} loading={data === null} />
      {data && rows.length === 0 && <p className="muted small" data-testid="blame-empty">{t('file.empty')}</p>}
      {rows.map((r) => (
        <div key={r.n} className={r.first ? 'br first' : 'br'} data-testid="blame-line" data-hash={r.hash}>
          <span className="bm">
            {r.first && (r.hash === ''
              ? <span className="muted small" data-testid="blame-uncommitted">{t('blame.uncommitted')}</span>
              : <button type="button" className="link-btn" data-testid="blame-commit" title={r.summary} onClick={() => p.onCommit(r.hash)}><span className="mono">{shortHash(r.hash)}</span> <span>{r.author}</span> <span className="muted small">{when(r.date, now)}</span></button>)}
          </span>
          <span className="dn" aria-hidden="true">{r.n}</span>
          <span className="dt">{r.text}</span>
        </div>
      ))}
      {data?.cut && <p className="muted small" data-testid="ws-diff-cut">{t('ws.diff.cut')}</p>}
    </div>
  )
}

/** The commits that changed this file, newest first. Choosing one shows it in the history. */
export function HistoryView(p: Props & { onCommit: (hash: string) => void }) {
  const { data, err } = useFileQuery<FileCommit[]>('file-log', p, parseFileLog)
  const now = Date.now()
  return (
    <div className="ws-diff diff-body" data-testid="filelog-view" aria-label={t('filelog.aria', { file: p.file })}>
      <Status err={err} loading={data === null} />
      {data && data.length === 0 && <p className="muted small" data-testid="filelog-empty">{t('filelog.empty')}</p>}
      <ul className="ws-list">
        {(data ?? []).map((c) => (
          <li key={c.hash} data-testid="filelog-item">
            <button type="button" className="ws-file" onClick={() => p.onCommit(c.hash)}>
              <span className="mono small muted">{shortHash(c.hash)}</span>
              <span className="grow ws-pull-title">{c.subject}</span>
              <span className="muted small">{c.author}</span>
              <span className="muted small">{when(c.date, now)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
