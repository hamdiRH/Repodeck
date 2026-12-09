import { useEffect, useRef, useState } from 'react'
import { t, tn } from '../i18n'
import { MAX_TITLE, amendBlocker, blocker, parseCommitAnswer, tickedPaths, type Risk } from '../staging'
import type { Problem, WorkView } from '../workspace'
import { isStale, toParts, type PartsMap } from '../parts'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
type Props = { path: string; view: WorkView; ticks: Record<string, boolean>; parts: PartsMap; ask: Ask; onStale: () => void; onDone: () => void }
type Outcome = { kind: 'ok'; message: string } | { kind: 'partial'; message: string; problem: Problem | null } | { kind: 'problem'; problem: Problem } | { kind: 'error'; reason: string }

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** Title, description, amend, Commit and Commit & Push. Only ticked files are recorded; secrets and big files ask first. */
export function CommitBox({ path, view, ticks, parts, ask, onStale, onDone }: Props) {
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [amend, setAmend] = useState(false)
  const [busy, setBusy] = useState(false)
  const [risks, setRisks] = useState<{ list: Risk[]; push: boolean } | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const ticked = tickedPaths(view.changes, ticks)
  const merging = view.operation === 'merge'
  const files = merging ? view.changes.map((c) => c.path) : ticked
  const partsList = merging ? [] : toParts(parts, files)
  const stop = blocker(view, files, title, amend) || (amend && partsList.length > 0 ? 'commit.parts.amend' : '')
  const noAmend = amendBlocker(view)
  const canAmend = noAmend === ''

  const send = async (push: boolean, confirmed: boolean) => {
    setBusy(true)
    setOutcome(null)
    try {
      const res = parseCommitAnswer(await ask('git-commit', { path, git: { files, title, body, push, op: amend ? 'amend' : '', branch: view.branch, operation: view.operation, confirmed, ...(partsList.length > 0 ? { parts: partsList } : {}) } }))
      if (!alive.current) return
      if (res.kind === 'risks') { setRisks({ list: res.risks, push }); return }
      setRisks(null)
      if (res.kind === 'problem') {
        if (partsList.length > 0 && isStale(`${res.problem.title} ${res.problem.help} ${res.problem.details}`)) { onStale(); setOutcome({ kind: 'error', reason: t('commit.parts.cleared') }) } else setOutcome({ kind: 'problem', problem: res.problem })
        return
      }
      setTitle(''); setBody(''); setAmend(false)
      setOutcome(res.kind === 'done' ? { kind: 'ok', message: res.message } : { kind: 'partial', message: res.message, problem: res.problem })
      onDone()
    } catch (e) {
      if (alive.current) { setRisks(null); setOutcome({ kind: 'error', reason: reason(e) }) }
    } finally {
      if (alive.current) setBusy(false)
    }
  }

  return (
    <div className="ws-commitbox" data-testid="commit-box">
      <label htmlFor="ws-title" className="field-label">{t('commit.title')}</label>
      <input id="ws-title" className="ws-input" data-testid="commit-title" value={title} disabled={busy} maxLength={300} autoComplete="off" placeholder={t('commit.title.placeholder')}
        onChange={(e: { target: { value: string } }) => { setTitle(e.target.value); setOutcome(null) }} />
      {title.trim().length > MAX_TITLE && <small className="warn" data-testid="commit-long">{t('commit.title.long', { n: MAX_TITLE })}</small>}
      <label htmlFor="ws-body" className="field-label">{t('commit.body')}</label>
      <textarea id="ws-body" className="ws-input" data-testid="commit-body" rows={3} value={body} disabled={busy} placeholder={t('commit.body.placeholder')}
        onChange={(e: { target: { value: string } }) => setBody(e.target.value)} />
      <label className="row small muted">
        <input type="checkbox" data-testid="commit-amend" checked={amend} disabled={busy || !canAmend} onChange={(e: { target: { checked: boolean } }) => setAmend(e.target.checked)} />
        {t('commit.amend')}
      </label>
      {!canAmend && <small className="muted" data-testid="commit-amend-why">{t(noAmend as Exclude<typeof noAmend, ''>)}</small>}
      {partsList.length > 0 && <small className="muted" data-testid="commit-parts-note">{tn('commit.parts.note', partsList.length)}</small>}
      {merging && <small className="muted" data-testid="commit-merge-note">{t('commit.merge.note')}</small>}
      {stop && <small className="muted" data-testid="commit-blocker">{t(stop)}</small>}
      <div className="row">
        <button type="button" className="btn-primary grow" data-testid="commit-go" disabled={busy || stop !== ''} onClick={() => void send(false, false)}>{busy ? t('commit.working') : amend ? t('commit.amend.go') : t('commit.go')}</button>
        <button type="button" className="btn grow" data-testid="commit-push" disabled={busy || stop !== ''} onClick={() => void send(true, false)}>{t('commit.push')}</button>
      </div>
      <small className="muted">{t('commit.hint')}</small>
      {outcome?.kind === 'ok' && <p className="good" role="status" data-testid="commit-done">{outcome.message || t('commit.done')}</p>}
      {outcome?.kind === 'partial' && (
        <div role="alert" data-testid="commit-partial"><p className="warn">{outcome.message || t('commit.partial')}</p>{outcome.problem && <ProblemText p={outcome.problem} />}</div>
      )}
      {outcome?.kind === 'problem' && <div role="alert" data-testid="commit-problem"><ProblemText p={outcome.problem} /></div>}
      {outcome?.kind === 'error' && <p className="bad" role="alert" data-testid="commit-error">{t('commit.failed', { reason: outcome.reason })}</p>}

      {risks && (
        <div className="modal-backdrop">
          <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="risk-title" data-testid="risk-dialog">
            <h2 id="risk-title" className="modal-title">{t('commit.risk.title')}</h2>
            <p className="muted">{t('commit.risk.body')}</p>
            <ul className="folder-list" data-testid="risk-list">
              {risks.list.map((r) => <li key={r.path} className="folder-row" data-testid="risk-item"><span className="mono">{r.path}</span><span className="warn small">{r.why}</span></li>)}
            </ul>
            <div className="modal-foot">
              <span className="spacer" />
              <button type="button" className="btn" data-testid="risk-cancel" autoFocus disabled={busy} onClick={() => setRisks(null)}>{t('commit.risk.cancel')}</button>
              <button type="button" className="btn-danger" data-testid="risk-ok" disabled={busy} onClick={() => void send(risks.push, true)}>{t('commit.risk.ok')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function ProblemText({ p }: { p: Problem }) {
  return (
    <>
      {p.title && <p className="bad"><strong>{p.title}</strong></p>}
      {p.help && <p className="muted small">{p.help}</p>}
      {p.details && <pre className="mono small wrap">{p.details}</pre>}
    </>
  )
}
