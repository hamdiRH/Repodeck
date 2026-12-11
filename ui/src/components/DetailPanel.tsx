import { useEffect, useRef, useState } from 'react'
import { t, tn } from '../i18n'
import { CHANGE_TONE, codeText, parseCommitInfo, shortHash, type CommitDetail, type WorkView } from '../workspace'
import type { Side } from '../changes'
import { fileTree, loadFilesMode, saveFilesMode, type FilesMode } from '../detail'
import { CommitHeader } from './CommitHeader'
import { CommitBox } from './CommitBox'
import { ChangesLists } from './ChangesLists'
import { DiscardAll } from './ToolButtons'
import type { NoticeData } from './Notice'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** Right column. Shows the modifications, or the files of the selected commit; a file opens its diff. Reading only. */
export function DetailPanel({ path, ask, commit, view, file, side, github, onOpen, onSelect, onBack, onChanged, onNotice }: { path: string; ask: Ask; commit: string; view: WorkView; file: string; side: Side | ''; github: string; onOpen: (file: string, side: Side | '') => void; onSelect: (hash: string) => void; onBack: () => void; onChanged: () => void; onNotice: (n: NoticeData) => void }) {
  const [mode, setMode] = useState<FilesMode>(loadFilesMode)
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => { setFolded(new Set()) }, [commit])
  const chooseMode = (m: FilesMode) => { setMode(m); saveFilesMode(m) }
  const toggleDir = (d: string) => setFolded((f) => { const n = new Set(f); if (n.has(d)) n.delete(d); else n.add(d); return n })
  const changes = view.changes
  const [info, setInfo] = useState<CommitDetail | null>(null)
  const [infoErr, setInfoErr] = useState('')
  const alive = useRef(true)
  const run = useRef(0)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const merging = view.operation === 'merge'

  useEffect(() => {
    setInfo(null); setInfoErr('')
    if (commit === '') return
    const mine = ++run.current
    ask('git-info', { path, git: { hash: commit } })
      .then((r) => { if (alive.current && mine === run.current) setInfo(parseCommitInfo(r)) })
      .catch((e) => { if (alive.current && mine === run.current) setInfoErr(reason(e)) })
  }, [commit, path])

  const files = commit === '' ? [] : info?.files ?? []
  const staged = view.changes.filter((c) => c.staged).map((c) => c.path)
  return (
    <div className="card ws-changes" aria-label={commit === '' ? t('ws.changes') : t('ws.commit.title', { hash: shortHash(commit) })} data-testid={commit === '' ? 'ws-changes-panel' : 'ws-commit-panel'}>
      {commit === '' ? (
        <div className="row">
          <h2 className="grow">{tn('ws.changes.title', changes.length)}</h2>
          {changes.length > 0 && <DiscardAll view={view} path={path} ask={ask} onChanged={() => { onOpen('', ''); onChanged() }} onNotice={onNotice} />}
        </div>
      ) : (
        <>
          <div className="row"><h2 className="grow">{t('ws.commit.title', { hash: shortHash(commit) })}</h2><button type="button" className="btn sm" data-testid="ws-back" onClick={onBack}>{t('ws.commit.back')}</button></div>
          {infoErr && <p className="bad" role="alert" data-testid="ws-info-error">{t('ws.error', { reason: infoErr })}</p>}
          {info && <CommitHeader info={info} github={github} path={path} ask={ask} onSelect={onSelect} />}
          {!info && !infoErr && <p className="muted">{t('ws.loading')}</p>}
        </>
      )}
      {commit === '' && changes.length === 0 && <p className="muted" data-testid="ws-clean">{t('ws.clean')}</p>}
      {commit !== '' && info && info.files.length === 0 && <p className="muted" data-testid="ws-nofiles">{t('ws.commit.nofiles')}</p>}
      {commit !== '' && files.length > 1 && (
        <div className="seg files-mode" role="group" aria-label={t('files.mode')}>
          <button type="button" className="btn sm" data-testid="files-path" aria-pressed={mode === 'path'} onClick={() => chooseMode('path')}>{t('files.path')}</button>
          <button type="button" className="btn sm" data-testid="files-tree" aria-pressed={mode === 'tree'} onClick={() => chooseMode('tree')}>{t('files.tree')}</button>
        </div>
      )}
      {commit === '' && changes.length > 0 && <ChangesLists view={view} path={path} ask={ask} file={file} side={side} onOpen={onOpen} onChanged={onChanged} onNotice={onNotice} />}
      {commit !== '' && <ul className="ws-list" data-testid="ws-changes">
        {(mode === 'tree' ? fileTree(files, folded) : files.map((f) => ({ kind: 'file' as const, file: f, name: f.path, depth: 0 }))).map((row) => {
          if (row.kind === 'dir') {
            const closed = folded.has(row.path)
            return (
              <li key={`d:${row.path}`} className="tree-dir" data-testid="tree-dir" style={{ paddingLeft: row.depth * 14 }}>
                <button type="button" className="ws-file" aria-expanded={!closed} aria-label={t('files.fold', { name: row.name })} onClick={() => toggleDir(row.path)}>
                  <svg className="ws-chev" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M3 1.5 7 5 3 8.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  <span className="mono small grow">{row.name}</span>
                  <span className="muted small">{row.count}</span>
                </button>
              </li>
            )
          }
          const c = row.file
          return (
            <li key={c.path} data-testid="ws-change" data-code={c.code} className={c.path === file ? 'on' : ''} style={mode === 'tree' ? { paddingLeft: row.depth * 14 } : undefined}>
              <button type="button" className="ws-file" aria-pressed={c.path === file} onClick={() => onOpen(c.path === file ? '' : c.path, '')} title={c.orig ? t('ws.renamed', { from: c.orig }) : t(codeText(c.code))}>
                <span className={`mono code ${CHANGE_TONE[c.code] ?? 'muted'}`}>{c.code}</span>
                <span className="mono small">{row.name}</span>
              </button>
            </li>
          )
        })}
      </ul>}
      {commit === '' && <CommitBox path={path} view={view} staged={staged} ask={ask} onDone={() => { onOpen('', ''); onChanged() }} />}
    </div>
  )
}
