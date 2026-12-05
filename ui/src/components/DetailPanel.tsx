import { useEffect, useRef, useState } from 'react'
import { classifyDiff } from '../graph'
import { t, tn } from '../i18n'
import { CHANGE_TONE, codeText, parseCommitInfo, parseDiffText, shortHash, type CommitDetail, type WorkView } from '../workspace'
import { nextTicks, setAll } from '../staging'
import { CommitBox } from './CommitBox'
import { DiscardAll } from './ToolButtons'
import type { NoticeData } from './Notice'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** Right column. Shows the modifications, or the files of the selected commit; a file opens its diff. Reading only. */
export function DetailPanel({ path, ask, commit, view, onBack, onChanged, onNotice }: { path: string; ask: Ask; commit: string; view: WorkView; onBack: () => void; onChanged: () => void; onNotice: (n: NoticeData) => void }) {
  const changes = view.changes
  const [ticks, setTicks] = useState<Record<string, boolean>>(() => nextTicks(changes, null))
  const [info, setInfo] = useState<CommitDetail | null>(null)
  const [infoErr, setInfoErr] = useState('')
  const [file, setFile] = useState('')
  const [diff, setDiff] = useState<string | null>(null)
  const [diffErr, setDiffErr] = useState('')
  const alive = useRef(true)
  const run = useRef(0)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  // keep the user's ticks when the list is read again; new files get the default
  useEffect(() => { setTicks((before) => nextTicks(changes, before)) }, [changes])
  const merging = view.operation === 'merge'
  const allOn = changes.length > 0 && changes.every((c) => ticks[c.path] || merging)

  useEffect(() => {
    setInfo(null); setInfoErr(''); setFile(''); setDiff(null); setDiffErr('')
    if (commit === '') return
    const mine = ++run.current
    ask('git-info', { path, git: { hash: commit } })
      .then((r) => { if (alive.current && mine === run.current) setInfo(parseCommitInfo(r)) })
      .catch((e) => { if (alive.current && mine === run.current) setInfoErr(reason(e)) })
  }, [commit, path])

  const open = (p: string) => {
    setFile(p); setDiff(null); setDiffErr('')
    const mine = ++run.current
    ask('git-diff', { path, git: commit ? { hash: commit, file: p } : { file: p } })
      .then((r) => { if (alive.current && mine === run.current) setDiff(parseDiffText(r)) })
      .catch((e) => { if (alive.current && mine === run.current) setDiffErr(reason(e)) })
  }

  const files = commit === '' ? changes : info?.files ?? []
  const d = diff === null ? null : classifyDiff(diff)
  return (
    <div className="card ws-changes" aria-label={commit === '' ? t('ws.changes') : t('ws.commit.title', { hash: shortHash(commit) })} data-testid={commit === '' ? 'ws-changes-panel' : 'ws-commit-panel'}>
      {commit === '' ? (
        <div className="row">
          <h2 className="grow">{tn('ws.changes.title', changes.length)}</h2>
          {changes.length > 0 && <DiscardAll view={view} path={path} ask={ask} onChanged={() => { setFile(''); setDiff(null); onChanged() }} onNotice={onNotice} />}
          {changes.length > 0 && !merging && <button type="button" className="btn sm" data-testid="stage-all" onClick={() => setTicks(setAll(changes, !allOn))}>{allOn ? t('commit.unstageAll') : t('commit.stageAll')}</button>}
        </div>
      ) : (
        <>
          <div className="row"><h2 className="grow">{t('ws.commit.title', { hash: shortHash(commit) })}</h2><button type="button" className="btn sm" data-testid="ws-back" onClick={onBack}>{t('ws.commit.back')}</button></div>
          {infoErr && <p className="bad" role="alert" data-testid="ws-info-error">{t('ws.error', { reason: infoErr })}</p>}
          {info && (
            <div data-testid="ws-info">
              <p className="ws-message" data-testid="ws-message">{info.message}</p>
              <p className="muted small">{info.author} · {info.date.slice(0, 16).replace('T', ' ')}</p>
            </div>
          )}
          {!info && !infoErr && <p className="muted">{t('ws.loading')}</p>}
        </>
      )}
      {commit === '' && changes.length === 0 && <p className="muted" data-testid="ws-clean">{t('ws.clean')}</p>}
      {commit !== '' && info && info.files.length === 0 && <p className="muted" data-testid="ws-nofiles">{t('ws.commit.nofiles')}</p>}
      <ul className="ws-list" data-testid="ws-changes">
        {files.map((c) => (
          <li key={c.path} data-testid="ws-change" data-code={c.code} className={c.path === file ? 'on' : ''}>
            {commit === '' && <input type="checkbox" data-testid="ws-tick" aria-label={t('commit.tick.aria', { file: c.path })} checked={merging || !!ticks[c.path]} disabled={merging} onChange={(e: { target: { checked: boolean } }) => setTicks({ ...ticks, [c.path]: e.target.checked })} />}
            <button type="button" className="ws-file" aria-pressed={c.path === file} onClick={() => open(c.path)} title={c.orig ? t('ws.renamed', { from: c.orig }) : t(codeText(c.code))}>
              <span className={`mono code ${CHANGE_TONE[c.code] ?? 'muted'}`}>{c.code}</span>
              <span className="mono small">{c.path}</span>
            </button>
          </li>
        ))}
      </ul>
      {commit === '' && <CommitBox path={path} view={view} ticks={ticks} ask={ask} onDone={() => { setFile(''); setDiff(null); onChanged() }} />}
      {diffErr && <p className="bad" role="alert" data-testid="ws-diff-error">{t('ws.error', { reason: diffErr })}</p>}
      {file && diff === null && !diffErr && <p className="muted small" data-testid="ws-diff-loading">{t('ws.diff.loading')}</p>}
      {d && (
        <div className="ws-diff" data-testid="ws-diff" aria-label={t('ws.diff.aria', { file })}>
          {d.lines.length === 0 && <p className="muted small">{t('ws.diff.empty')}</p>}
          <pre className="mono">{d.lines.map((l, i) => <span key={i} className={`dl ${l.kind}`}>{l.text + '\n'}</span>)}</pre>
          {d.cut && <p className="muted small" data-testid="ws-diff-cut">{t('ws.diff.cut')}</p>}
        </div>
      )}
    </div>
  )
}
