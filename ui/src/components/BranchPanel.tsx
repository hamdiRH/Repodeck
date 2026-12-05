import { useEffect, useRef, useState } from 'react'
import { t } from '../i18n'
import { actionsFor, filterRefs, nameProblem, parseBranchAnswer, stashBlocker, type Act } from '../branches'
import type { Problem, Ref, WorkView } from '../workspace'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
type Props = { view: WorkView; path: string; ask: Ask; onChanged: () => void }
type Dlg =
  | { kind: 'create'; from: Ref | null }
  | { kind: 'rename'; ref: Ref }
  | { kind: 'merge' | 'rebase' | 'delete'; ref: Ref }
  | { kind: 'force'; ref: Ref; problem: Problem }
type Status = { tone: 'good' | 'warn' | 'bad'; text: string; problem: Problem | null }

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** The left column of the workspace: find, switch, create, rename, delete, merge and rebase branches, and use stashes. */
export function BranchPanel({ view, path, ask, onChanged }: Props) {
  const [filter, setFilter] = useState('')
  const [selected, setSelected] = useState('')
  const [dlg, setDlg] = useState<Dlg | null>(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<Status | null>(null)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const local = filterRefs(view.refs.filter((r) => r.kind === 'local'), filter)
  const remote = filterRefs(view.refs.filter((r) => r.kind === 'remote' && !r.name.endsWith('/HEAD')), filter)
  const tags = filterRefs(view.refs.filter((r) => r.kind === 'tag'), filter)
  const chosen = view.refs.find((r) => r.full === selected) ?? null
  const localNames = view.refs.filter((r) => r.kind === 'local').map((r) => r.name)
  const stop = stashBlocker(view)

  /** One write to the engine. Returns true when it worked, so a dialog can close. */
  const send = async (op: string, ref: string, name: string): Promise<{ ok: boolean; problem: Problem | null; reason: string }> => {
    setBusy(true)
    setStatus(null)
    try {
      const res = parseBranchAnswer(await ask('git-branch', { path, git: { op, ref, name, branch: view.branch, operation: view.operation } }))
      if (!alive.current) return { ok: false, problem: null, reason: '' }
      if (res.kind === 'problem') return { ok: false, problem: res.problem, reason: '' }
      setStatus({ tone: res.conflicts ? 'warn' : 'good', text: res.message, problem: null })
      setSelected('')
      onChanged()
      return { ok: true, problem: null, reason: '' }
    } catch (e) {
      return { ok: false, problem: null, reason: reason(e) }
    } finally {
      if (alive.current) setBusy(false)
    }
  }
  const quick = async (op: string, ref: string) => {
    const r = await send(op, ref, '')
    if (!r.ok && alive.current) setStatus({ tone: 'bad', text: r.reason, problem: r.problem })
  }

  const pick = (id: Act, ref: Ref) => {
    if (id === 'switch') void quick('checkout', ref.full)
    else if (id === 'branch') setDlg({ kind: 'create', from: ref })
    else setDlg({ kind: id, ref })
  }

  const row = (r: Ref, testid: string) => (
    <li key={r.full} className={selected === r.full ? 'on' : r.current ? 'cur' : ''} data-testid={testid} data-current={r.current}>
      <button type="button" className="ws-file" data-testid="ws-ref-pick" aria-pressed={selected === r.full} disabled={busy} onClick={() => setSelected(selected === r.full ? '' : r.full)}>
        <span className="mono grow">{r.name}</span>
        {r.current && <span className="pill ok small" data-testid="ws-head-mark">{t('ws.head')}</span>}
        {r.track && <span className="muted small">{r.track}</span>}
      </button>
    </li>
  )

  return (
    <aside className="card ws-side" aria-label={t('ws.branches')}>
      <input className="ws-input" data-testid="ws-filter" type="search" value={filter} placeholder={t('branch.filter')} aria-label={t('branch.filter')} autoComplete="off"
        onChange={(e: { target: { value: string } }) => setFilter(e.target.value)} />
      <button type="button" className="btn-primary" data-testid="branch-new" disabled={busy} onClick={() => setDlg({ kind: 'create', from: null })}>{t('branch.new')}</button>
      {status && (
        <div role={status.tone === 'bad' ? 'alert' : 'status'} data-testid="branch-status" data-tone={status.tone}>
          <p className={status.tone} data-testid="branch-message">{status.text}</p>
          {status.problem && <ProblemText p={status.problem} />}
        </div>
      )}
      <div className="lbl">{t('ws.branches.local', { n: local.length })}</div>
      <ul className="ws-list" data-testid="ws-local">{local.map((r) => row(r, 'ws-ref'))}</ul>
      {remote.length > 0 && <div className="lbl">{t('ws.branches.remote', { n: remote.length })}</div>}
      <ul className="ws-list" data-testid="ws-remote">{remote.map((r) => row(r, 'ws-remote-ref'))}</ul>
      {tags.length > 0 && <div className="lbl">{t('ws.branches.tags', { n: tags.length })}</div>}
      <ul className="ws-list" data-testid="ws-tags">{tags.map((r) => row(r, 'ws-tag-ref'))}</ul>
      {filter.trim() !== '' && local.length + remote.length + tags.length === 0 && <small className="muted" data-testid="branch-nomatch">{t('branch.nomatch')}</small>}

      {chosen && (
        <div className="ws-actions" role="group" aria-label={t('branch.actions', { name: chosen.name })} data-testid="branch-actions">
          <div className="small"><strong className="mono">{chosen.name}</strong></div>
          {actionsFor(chosen, view).map((c) => (
            <button key={c.id} type="button" className="btn" data-testid={`act-${c.id}`} disabled={busy || c.blocked !== ''} title={c.blocked ? t(c.blocked) : ''} onClick={() => pick(c.id, chosen)}>
              {c.id === 'merge' || c.id === 'rebase' ? t(`branch.act.${c.id}`, { into: view.branch }) : t(`branch.act.${c.id}`)}
            </button>
          ))}
          {actionsFor(chosen, view).filter((c) => c.blocked !== '').map((c) => <small key={c.id} className="muted" data-testid={`why-${c.id}`}>{t(c.blocked as Exclude<typeof c.blocked, ''>)}</small>)}
        </div>
      )}

      <div className="lbl">{t('ws.branches.stashes', { n: view.stashes.length })}</div>
      <ul className="ws-list" data-testid="ws-stashes">
        {view.stashes.map((s) => (
          <li key={s.hash || s.ref} data-testid="ws-stash">
            <span className="mono small grow" title={`${s.ref}: ${s.message}`}>{`${s.ref}: ${s.message}`}</span>
            <button type="button" className="btn" data-testid="stash-pop" disabled={busy || view.operation !== ''} aria-label={t('branch.stash.pop.aria', { ref: s.ref })} onClick={() => void quick('stash-pop', s.hash)}>{t('branch.stash.pop')}</button>
          </li>
        ))}
      </ul>
      <button type="button" className="btn" data-testid="stash-go" disabled={busy || stop !== ''} onClick={() => void quick('stash', '')}>{t('branch.stash.go')}</button>
      {stop !== '' && <small className="muted" data-testid="stash-why">{t(stop)}</small>}

      {dlg && <BranchDialog dlg={dlg} view={view} localNames={localNames} busy={busy} send={send} onForce={(ref, problem) => setDlg({ kind: 'force', ref, problem })} onClose={() => setDlg(null)} />}
    </aside>
  )
}

type SendFn = (op: string, ref: string, name: string) => Promise<{ ok: boolean; problem: Problem | null; reason: string }>
type DialogProps = { dlg: Dlg; view: WorkView; localNames: string[]; busy: boolean; send: SendFn; onForce: (ref: Ref, problem: Problem) => void; onClose: () => void }

function BranchDialog({ dlg, view, localNames, busy, send, onForce, onClose }: DialogProps) {
  const start = dlg.kind === 'rename' ? dlg.ref.name : ''
  const [name, setName] = useState(start)
  const [fail, setFail] = useState<{ problem: Problem | null; reason: string } | null>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const naming = dlg.kind === 'create' || dlg.kind === 'rename'
  const why = naming ? nameProblem(name, localNames, start) : ''
  const into = view.branch
  const ref = dlg.kind === 'create' ? dlg.from : dlg.ref

  const go = async () => {
    setFail(null)
    const op = dlg.kind === 'create' ? 'create' : dlg.kind === 'force' ? 'delete-force' : dlg.kind
    const r = await send(op, ref ? ref.full : '', naming ? name.trim() : '')
    if (r.ok) { onClose(); return }
    if (dlg.kind === 'delete' && r.problem) { onForce(dlg.ref, r.problem); return }
    setFail({ problem: r.problem, reason: r.reason })
  }

  const title = dlg.kind === 'create' ? t('branch.create.title')
    : dlg.kind === 'rename' ? t('branch.rename.title', { name: dlg.ref.name })
    : dlg.kind === 'merge' ? t('branch.merge.title', { name: dlg.ref.name, into })
    : dlg.kind === 'rebase' ? t('branch.rebase.title', { name: dlg.ref.name, into })
    : dlg.kind === 'delete' ? t('branch.delete.title', { name: dlg.ref.name })
    : t('branch.force.title', { name: dlg.ref.name })
  const body = dlg.kind === 'create' ? (dlg.from ? t('branch.create.from', { name: dlg.from.name }) : t('branch.create.head'))
    : dlg.kind === 'rename' ? t('branch.rename.body')
    : dlg.kind === 'merge' ? t('branch.merge.body', { name: dlg.ref.name, into })
    : dlg.kind === 'rebase' ? t('branch.rebase.body', { name: dlg.ref.name, into })
    : dlg.kind === 'delete' ? t('branch.delete.body')
    : t('branch.force.body')
  const label = dlg.kind === 'create' ? t('branch.create.go') : dlg.kind === 'rename' ? t('branch.rename.go') : dlg.kind === 'merge' ? t('branch.merge.go')
    : dlg.kind === 'rebase' ? t('branch.rebase.go') : dlg.kind === 'delete' ? t('branch.delete.go') : t('branch.force.go')
  const danger = dlg.kind === 'delete' || dlg.kind === 'force'

  return (
    <div className="modal-backdrop">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="branch-title" data-testid="branch-dialog" data-kind={dlg.kind}>
        <h2 id="branch-title" className="modal-title">{title}</h2>
        <p className="muted" data-testid="branch-body">{body}</p>
        {dlg.kind === 'force' && <ProblemText p={dlg.problem} />}
        {naming && (
          <>
            <label htmlFor="branch-name" className="field-label">{t('branch.name')}</label>
            <input id="branch-name" className="ws-input mono" data-testid="branch-name" value={name} disabled={busy} autoFocus autoComplete="off" spellCheck={false}
              onChange={(e: { target: { value: string } }) => { setName(e.target.value); setFail(null) }}
              onKeyDown={(e: { key: string }) => { if (e.key === 'Enter' && why === '' && !busy) void go() }} />
            {name !== '' && why !== '' && <small className="warn" data-testid="branch-name-why">{t(why)}</small>}
          </>
        )}
        {fail?.problem && <div role="alert" data-testid="branch-fail"><ProblemText p={fail.problem} /></div>}
        {fail && !fail.problem && <p className="bad" role="alert" data-testid="branch-fail">{t('branch.failed', { reason: fail.reason })}</p>}
        <div className="modal-foot">
          <span className="spacer" />
          <button type="button" className="btn" data-testid="branch-cancel" disabled={busy} onClick={onClose}>{t('branch.cancel')}</button>
          <button type="button" className={danger ? 'btn-danger' : 'btn-primary'} data-testid="branch-go" disabled={busy || (naming && why !== '')} onClick={() => void go()}>{busy ? t('commit.working') : label}</button>
        </div>
      </div>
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
