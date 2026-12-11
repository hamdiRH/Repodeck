import { useEffect, useRef, useState } from 'react'
import { t } from '../i18n'
import { Ico } from './Ico'
import { classifyDiff } from '../graph'
import { parseDiffText, type WorkView } from '../workspace'
import { discardBlocker, parseSaved, savedSummary, undoBlocker, undoKey, writeGit, type Outcome, type Saved } from '../recover'
import { when } from './HistoryPanel'
import { ProblemText, type NoticeData } from './Notice'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
type Props = { view: WorkView; path: string; ask: Ask; onChanged: () => void; onNotice: (n: NoticeData) => void }

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e))
export const toNotice = (o: Outcome): NoticeData => (o.ok ? { tone: o.message.startsWith('Conflicts found') ? 'warn' : 'good', text: o.message, problem: null } : { tone: 'bad', text: o.reason, problem: o.problem })

/** Undo and Recover, in the header between Pull request and Pull on the Workspace board. */
export function ToolButtons({ view, path, ask, onChanged, onNotice }: Props) {
  const [dlg, setDlg] = useState<'undo' | 'recover' | null>(null)
  const stop = undoBlocker(view)
  return (
    <>
      <button type="button" className="btn tb" data-testid="undo-btn" disabled={stop !== ''} title={stop !== '' ? t(stop) : t('undo.title', { what: t(undoKey(view.undo!.kind), { detail: view.undo!.detail }) })} onClick={() => setDlg('undo')}><Ico name="undo" /><span>{t('undo.button')}</span></button>
      <button type="button" className="btn tb" data-testid="recover-btn" title={t('recover.hint')} onClick={() => setDlg('recover')}><Ico name="recover" /><span>{t('recover.button')}</span></button>
      {dlg === 'undo' && view.undo && <UndoDialog view={view} path={path} ask={ask} onChanged={onChanged} onNotice={onNotice} onClose={() => setDlg(null)} />}
      {dlg === 'recover' && <RecoverDialog view={view} path={path} ask={ask} onChanged={onChanged} onClose={() => setDlg(null)} />}
    </>
  )
}

function useAlive() {
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  return alive
}
function useEscape(onClose: () => void, busy: boolean) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, busy])
}

function UndoDialog({ view, path, ask, onChanged, onNotice, onClose }: Props & { onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  const [fail, setFail] = useState<Outcome | null>(null)
  const alive = useAlive()
  useEscape(onClose, busy)
  const u = view.undo!
  const go = async () => {
    setBusy(true)
    setFail(null)
    const o = await writeGit(ask, 'git-undo', path, view, { ref: u.id })
    if (!alive.current) return
    setBusy(false)
    if (o.ok) { onNotice(toNotice(o)); onChanged(); onClose() } else setFail(o)
  }
  const what = t(undoKey(u.kind), { detail: u.detail })
  return (
    <div className="modal-backdrop">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="undo-title" data-testid="undo-dialog">
        <h2 id="undo-title" className="modal-title">{t('undo.title', { what })}</h2>
        <p className="muted">{t('undo.body')}</p>
        {fail && !fail.ok && (fail.problem ? <div role="alert" data-testid="undo-fail"><ProblemText p={fail.problem} /></div> : <p className="bad" role="alert" data-testid="undo-fail">{t('branch.failed', { reason: fail.reason })}</p>)}
        <div className="modal-foot">
          <span className="spacer" />
          <button type="button" className="btn" data-testid="undo-cancel" autoFocus disabled={busy} onClick={onClose}>{t('branch.cancel')}</button>
          <button type="button" className="btn-primary" data-testid="undo-go" disabled={busy} onClick={() => void go()}>{busy ? t('commit.working') : t('undo.go')}</button>
        </div>
      </div>
    </div>
  )
}

type Phase = { kind: 'loading' } | { kind: 'ready'; list: Saved[] } | { kind: 'failed'; reason: string }

function RecoverDialog({ view, path, ask, onChanged, onClose }: Omit<Props, 'onNotice'> & { onClose: () => void }) {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' })
  const [busy, setBusy] = useState('')
  const [result, setResult] = useState<NoticeData | null>(null)
  const [shown, setShown] = useState<{ ref: string; diff: string | null; err: string } | null>(null)
  const alive = useAlive()
  useEscape(onClose, busy !== '')

  const load = async () => {
    try {
      const list = parseSaved(await ask('git-query', { path, git: { op: 'saved' } }))
      if (alive.current) setPhase({ kind: 'ready', list })
    } catch (e) {
      if (alive.current) setPhase({ kind: 'failed', reason: reason(e) })
    }
  }
  useEffect(() => { void load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (op: 'saved-restore' | 'saved-delete', ref: string) => {
    setBusy(ref || 'old')
    setResult(null)
    const o = await writeGit(ask, 'git-do', path, view, { op, ref })
    if (!alive.current) return
    setBusy('')
    setResult(toNotice(o))
    if (o.ok) { if (shown?.ref === ref) setShown(null); onChanged(); await load() }
  }
  const show = async (ref: string) => {
    if (shown?.ref === ref) { setShown(null); return }
    setShown({ ref, diff: null, err: '' })
    try {
      const d = parseDiffText(await ask('git-query', { path, git: { op: 'saved-show', ref } }))
      if (alive.current) setShown((s) => (s && s.ref === ref ? { ref, diff: d, err: '' } : s))
    } catch (e) {
      if (alive.current) setShown((s) => (s && s.ref === ref ? { ref, diff: null, err: reason(e) } : s))
    }
  }

  const now = Date.now()
  return (
    <div className="modal-backdrop">
      <div className="modal wide" role="dialog" aria-modal="true" aria-labelledby="rec-title" data-testid="recover-dialog">
        <h2 id="rec-title" className="modal-title">{t('recover.title')}</h2>
        <p className="muted">{t('recover.body')}</p>
        {phase.kind === 'loading' && <p className="muted" role="status" data-testid="recover-loading">{t('ws.loading')}</p>}
        {phase.kind === 'failed' && <p className="bad" role="alert" data-testid="recover-error">{t('ws.error', { reason: phase.reason })}</p>}
        {phase.kind === 'ready' && phase.list.length === 0 && <p className="muted" data-testid="recover-empty">{t('recover.empty')}</p>}
        {phase.kind === 'ready' && phase.list.length > 0 && (
          <ul className="folder-list" data-testid="recover-list">
            {phase.list.map((s) => {
              const sum = savedSummary(s)
              return (
                <li key={s.ref} className="saved-row" data-testid="recover-item" data-kind={s.kind}>
                  <div className="saved-main">
                    <span className="pill info">{t(s.kind === 'files' ? 'recover.kind.files' : 'recover.kind.commit')}</span>
                    <span className="mono small saved-title" data-testid="recover-title" title={s.kind === 'files' ? s.files.join('\n') : s.title}>{sum.title}{sum.more > 0 ? ` ${t('recover.more', { n: sum.more })}` : ''}</span>
                    <span className="muted small">{when(s.when, now)}</span>
                  </div>
                  <div className="row">
                    <button type="button" className="btn sm" data-testid="recover-show" aria-pressed={shown?.ref === s.ref} disabled={busy !== ''} onClick={() => void show(s.ref)}>{t('recover.show')}</button>
                    <button type="button" className="btn sm" data-testid="recover-restore" disabled={busy !== '' || !s.usable} title={s.usable ? '' : t('recover.unusable')} onClick={() => void act('saved-restore', s.ref)}>{busy === s.ref ? t('commit.working') : t('recover.restore')}</button>
                    <button type="button" className="btn sm" data-testid="recover-delete" disabled={busy !== ''} aria-label={t('recover.delete.aria')} onClick={() => void act('saved-delete', s.ref)}>{t('recover.delete')}</button>
                  </div>
                  {shown?.ref === s.ref && (
                    <div className="ws-diff" data-testid="recover-diff">
                      {shown.err && <p className="bad small">{t('ws.error', { reason: shown.err })}</p>}
                      {shown.diff === null && !shown.err && <p className="muted small">{t('ws.diff.loading')}</p>}
                      {shown.diff !== null && <pre className="mono">{classifyDiff(shown.diff).lines.map((l, i) => <span key={i} className={`dl ${l.kind}`}>{l.text + '\n'}</span>)}</pre>}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {result && (
          <div role={result.tone === 'bad' ? 'alert' : 'status'} data-testid="recover-result" data-tone={result.tone}>
            {result.text && <p className={result.tone}>{result.text}</p>}
            {result.problem && <ProblemText p={result.problem} />}
          </div>
        )}
        <div className="modal-foot">
          <button type="button" className="btn" data-testid="recover-old" disabled={busy !== '' || phase.kind !== 'ready' || phase.list.length === 0} onClick={() => void act('saved-delete', '')}>{t('recover.old')}</button>
          <span className="spacer" />
          <button type="button" className="btn-primary" data-testid="recover-close" autoFocus disabled={busy !== ''} onClick={onClose}>{t('recover.close')}</button>
        </div>
      </div>
    </div>
  )
}

/** "Discard all" for the Modifications panel: asks first, names every file, and says a copy is kept. */
export function DiscardAll({ view, path, ask, onChanged, onNotice }: Props) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [fail, setFail] = useState<Outcome | null>(null)
  const alive = useAlive()
  useEscape(() => setOpen(false), busy)
  const stop = discardBlocker(view)
  const created = view.changes.filter((c) => c.code === '?' || c.code === 'A').length
  const go = async () => {
    setBusy(true)
    setFail(null)
    const o = await writeGit(ask, 'git-discard', path, view, { files: view.changes.map((c) => c.path) })
    if (!alive.current) return
    setBusy(false)
    if (o.ok) { setOpen(false); onNotice(toNotice(o)); onChanged() } else setFail(o)
  }
  return (
    <>
      <button type="button" className="btn sm" data-testid="discard-all" disabled={stop !== ''} title={stop ? t(stop) : ''} onClick={() => { setFail(null); setOpen(true) }}>{t('discard.all')}</button>
      {open && (
        <div className="modal-backdrop">
          <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="discard-title" data-testid="discard-dialog">
            <h2 id="discard-title" className="modal-title">{t('discard.title')}</h2>
            <p className="muted">{t('discard.body')}</p>
            {created > 0 && <p className="warn small" data-testid="discard-new">{t('discard.new', { n: created })}</p>}
            <ul className="folder-list" data-testid="discard-files">
              {view.changes.map((c) => <li key={c.path} className="folder-row"><span className="mono small">{c.path}</span></li>)}
            </ul>
            {fail && !fail.ok && (fail.problem ? <div role="alert" data-testid="discard-fail"><ProblemText p={fail.problem} /></div> : <p className="bad" role="alert" data-testid="discard-fail">{t('branch.failed', { reason: fail.reason })}</p>)}
            <div className="modal-foot">
              <span className="spacer" />
              <button type="button" className="btn" data-testid="discard-cancel" autoFocus disabled={busy} onClick={() => setOpen(false)}>{t('branch.cancel')}</button>
              <button type="button" className="btn-danger" data-testid="discard-go" disabled={busy} onClick={() => void go()}>{busy ? t('commit.working') : t('discard.go')}</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
