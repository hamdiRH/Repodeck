import { useEffect, useRef, useState, type ReactNode } from 'react'
import { t } from '../i18n'
import { actionsFor, branchTree, filterRefs, nameProblem, parseBranchAnswer, stashBlocker, type Act, type TreeNode } from '../branches'
import type { Problem, Ref, WorkView } from '../workspace'
import { canSwitch, filterPulls, isShown, jumpTarget, loadOpen, pullTarget, saveOpen, toggleOpen, type Pull, type SectionId } from '../sections'
import type { usePulls } from '../usePulls'
import { popTarget, type TopCommand } from '../topbar'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
type Props = { view: WorkView; path: string; ask: Ask; onChanged: () => void; onJump: (hash: string) => void; cmd?: TopCommand | null; pulls: ReturnType<typeof usePulls>; focusPulls?: number }
type Dlg =
  | { kind: 'create'; from: Ref | null }
  | { kind: 'rename'; ref: Ref }
  | { kind: 'merge' | 'rebase' | 'delete'; ref: Ref }
  | { kind: 'force'; ref: Ref; problem: Problem }
type Status = { tone: 'good' | 'warn' | 'bad'; text: string; problem: Problem | null }

const MODE_KEY = 'repodeck.branchview'
function loadMode(): 'list' | 'tree' {
  try { return localStorage.getItem(MODE_KEY) === 'tree' ? 'tree' : 'list' } catch { return 'list' } // storage can be blocked
}
function saveMode(m: 'list' | 'tree'): void {
  try { localStorage.setItem(MODE_KEY, m) } catch { /* nothing to do */ }
}

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** The left column of the workspace: find, switch, create, rename, delete, merge and rebase branches, and use stashes. */
export function BranchPanel({ view, path, ask, onChanged, onJump, cmd = null, pulls, focusPulls = 0 }: Props) {
  const [filter, setFilter] = useState('')
  const [selected, setSelected] = useState('')
  const [dlg, setDlg] = useState<Dlg | null>(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<Status | null>(null)
  const [open, setOpen] = useState(loadOpen)
  const [far, setFar] = useState('')
  const [mode, setMode] = useState<'list' | 'tree'>(loadMode)
  const [shut, setShut] = useState<string[]>([]) // folders of the tree that are folded
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const fold = (id: SectionId) => setOpen((o) => { const next = toggleOpen(o, id); saveOpen(next); return next })
  // The top bar's pull request chip asks to see the list: open the section and bring it into view.
  const seenFocus = useRef(focusPulls)
  useEffect(() => {
    if (focusPulls === seenFocus.current) return
    seenFocus.current = focusPulls
    setOpen((o) => { if (o.pulls) return o; const next = { ...o, pulls: true }; saveOpen(next); return next })
    setTimeout(() => document.querySelector('[data-testid="sec-pulls-fold"]')?.scrollIntoView?.({ block: 'nearest' }), 0)
  }, [focusPulls])
  const pullRows = filterPulls(pulls.data?.pulls ?? [], filter)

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

  /** The top bar's Branch, Stash and Pop buttons ask this panel to do the work, so there is one way to do each. */
  const seen = useRef(cmd?.n ?? 0)
  useEffect(() => {
    if (!cmd || cmd.n === seen.current) return
    seen.current = cmd.n
    if (cmd.name === 'create') setDlg({ kind: 'create', from: null })
    else if (cmd.name === 'stash') void quick('stash', '')
    else { const s = popTarget(view); if (s) void quick('stash-pop', s.hash) }
  })
  const pick = (id: Act, ref: Ref) => {
    if (id === 'switch') void quick('checkout', ref.full)
    else if (id === 'branch') setDlg({ kind: 'create', from: ref })
    else setDlg({ kind: id, ref })
  }

  const jump = (hash: string, name: string) => {
    if (hash !== '') { setFar(''); onJump(hash) } else setFar(name)
  }
  const choose = (r: Ref) => {
    const on = selected !== r.full
    setSelected(on ? r.full : '')
    if (on) jump(jumpTarget(r, view.commits), r.name)
  }
  const openPull = async (p: Pull) => {
    try {
      await ask('open', { path, app: 'pull', url: p.url })
    } catch (e) {
      setStatus({ tone: 'bad', text: t('pulls.open.failed', { reason: reason(e) }), problem: null })
    }
  }

  const row = (r: Ref, testid: string, label: string = r.name) => (
    <li key={r.full} className={selected === r.full ? 'on' : r.current ? 'cur' : ''} data-testid={testid} data-current={r.current}>
      <button type="button" className="ws-file" data-testid="ws-ref-pick" aria-pressed={selected === r.full} disabled={busy} title={t('sec.switch.hint')} onClick={() => choose(r)}
        onDoubleClick={() => { if (canSwitch(r, view.operation)) void quick('checkout', r.full) }}>
        <span className="mono grow" title={r.name}>{label}</span>
        {r.current && <span className="pill ok small" data-testid="ws-head-mark">{t('ws.head')}</span>}
        {r.track && <span className="muted small">{r.track}</span>}
      </button>
    </li>
  )

  const toggleFolder = (id: string) => setShut((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  const tree = (refs: Ref[], scope: string, wrap: string, testid: string): ReactNode => {
    const walk = (nodes: TreeNode[], depth: number): ReactNode => nodes.map((n) => {
      if (n.kind === 'ref') return <div key={n.ref.full} className="tree-leaf" style={{ paddingInlineStart: depth * 14 }}><ul className="ws-list">{row(n.ref, testid, n.label)}</ul></div>
      const id = `${scope}:${n.key}`
      const closed = filter.trim() === '' && shut.includes(id)
      return (
        <div key={id} className="tree-folder" data-testid="ws-folder" data-open={!closed}>
          <button type="button" className="ws-file tree-name" style={{ paddingInlineStart: depth * 14 + 4 }} data-testid="ws-folder-toggle" aria-expanded={!closed} onClick={() => toggleFolder(id)}>
            <svg className="ws-chev" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M3 1.5 7 5 3 8.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
            <span className="grow">{n.name}</span><span className="muted small">{n.count}</span>
          </button>
          {!closed && walk(n.children, depth + 1)}
        </div>
      )
    })
    return <div className="ws-tree" data-testid={`${wrap}-tree`}>{walk(branchTree(refs), 0)}</div>
  }
  const pickMode = (m: 'list' | 'tree') => { setMode(m); saveMode(m) }

  return (
    <aside className="card ws-side" aria-label={t('ws.branches')}>
      <div className="ws-viewbar">
        <div className="seg" role="group" aria-label={t('ws.mode')}>
          <button type="button" className={mode === 'list' ? 'on' : ''} data-testid="ws-mode-list" aria-pressed={mode === 'list'} onClick={() => pickMode('list')}>{t('ws.mode.list')}</button>
          <button type="button" className={mode === 'tree' ? 'on' : ''} data-testid="ws-mode-tree" aria-pressed={mode === 'tree'} onClick={() => pickMode('tree')}>{t('ws.mode.tree')}</button>
        </div>
        <span className="muted small" data-testid="ws-viewing">{t('ws.viewing', { n: view.commits.length })}</span>
      </div>
      <input className="ws-input" data-testid="ws-filter" type="search" value={filter} placeholder={t('branch.filter')} aria-label={t('branch.filter')} autoComplete="off"
        onChange={(e: { target: { value: string } }) => setFilter(e.target.value)} />
      <button type="button" className="btn-primary" data-testid="branch-new" disabled={busy} onClick={() => setDlg({ kind: 'create', from: null })}>{t('branch.new')}</button>
      {status && (
        <div role={status.tone === 'bad' ? 'alert' : 'status'} data-testid="branch-status" data-tone={status.tone}>
          <p className={status.tone} data-testid="branch-message">{status.text}</p>
          {status.problem && <ProblemText p={status.problem} />}
        </div>
      )}
      <Section id="local" title={t('ws.branches.local', { n: local.length })} open={isShown(open, 'local', filter)} onFold={fold}>
        {mode === 'tree' ? tree(local, 'local', 'ws-local', 'ws-ref') : <ul className="ws-list" data-testid="ws-local">{local.map((r) => row(r, 'ws-ref'))}</ul>}
      </Section>
      {remote.length > 0 && (
        <Section id="remote" title={t('ws.branches.remote', { n: remote.length })} open={isShown(open, 'remote', filter)} onFold={fold}>
          {mode === 'tree' ? tree(remote, 'remote', 'ws-remote', 'ws-remote-ref') : <ul className="ws-list" data-testid="ws-remote">{remote.map((r) => row(r, 'ws-remote-ref'))}</ul>}
        </Section>
      )}
      <Section id="pulls" title={t('ws.branches.pulls', { n: pullRows.length })} open={isShown(open, 'pulls', filter)} onFold={fold}
        extra={<button type="button" className="btn small" data-testid="pulls-reload" disabled={pulls.loading} aria-label={t('pulls.reload.aria')} onClick={() => void pulls.reload()}>{t('pulls.reload')}</button>}>
        {pulls.loading && pulls.data === null && <small className="muted" role="status" data-testid="pulls-loading">{t('pulls.loading')}</small>}
        {pulls.data && pulls.data.note !== '' && <small className="muted" role="status" data-testid="pulls-note">{t(`pulls.note.${pulls.data.note}`)}</small>}
        {pulls.data && pulls.data.note === '' && pullRows.length === 0 && filter.trim() === '' && <small className="muted" data-testid="pulls-none">{t('pulls.none')}</small>}
        <ul className="ws-list" data-testid="ws-pulls">
          {pullRows.map((p) => (
            <li key={p.number} data-testid="ws-pull">
              <button type="button" className="ws-file" data-testid="ws-pull-pick" title={t('pulls.by', { author: p.author, branch: p.branch })}
                onClick={() => jump(pullTarget(p, view.refs, view.commits), p.branch)} onDoubleClick={() => void openPull(p)}>
                <span className="muted small">{`#${p.number}`}</span>
                <span className="grow ws-pull-title">{p.title}</span>
                {p.draft && <span className="pill small" data-testid="ws-pull-draft">{t('pulls.draft')}</span>}
              </button>
              <button type="button" className="btn small" data-testid="pull-open" aria-label={t('pulls.open.aria', { n: p.number })} onClick={() => void openPull(p)}>{t('pulls.open')}</button>
            </li>
          ))}
        </ul>
      </Section>
      {tags.length > 0 && (
        <Section id="tags" title={t('ws.branches.tags', { n: tags.length })} open={isShown(open, 'tags', filter)} onFold={fold}>
          <ul className="ws-list" data-testid="ws-tags">{tags.map((r) => row(r, 'ws-tag-ref'))}</ul>
        </Section>
      )}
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

      <Section id="stashes" title={t('ws.branches.stashes', { n: view.stashes.length })} open={isShown(open, 'stashes', filter)} onFold={fold}>
        <ul className="ws-list" data-testid="ws-stashes">
          {view.stashes.map((s) => (
            <li key={s.hash || s.ref} data-testid="ws-stash">
              <span className="mono small grow" title={`${s.ref}: ${s.message}`}>{`${s.ref}: ${s.message}`}</span>
              <button type="button" className="btn" data-testid="stash-pop" disabled={busy || view.operation !== ''} aria-label={t('branch.stash.pop.aria', { ref: s.ref })} onClick={() => void quick('stash-pop', s.hash)}>{t('branch.stash.pop')}</button>
            </li>
          ))}
        </ul>
      </Section>
      <button type="button" className="btn" data-testid="stash-go" disabled={busy || stop !== ''} onClick={() => void quick('stash', '')}>{t('branch.stash.go')}</button>
      {stop !== '' && <small className="muted" data-testid="stash-why">{t(stop)}</small>}

      {/* at the end, so showing it never moves the rows above (a double click needs them to stay still) */}
      {far !== '' && <small className="muted ws-far" role="status" data-testid="jump-far">{t('sec.jump.far', { name: far })}</small>}
      {dlg && <BranchDialog dlg={dlg} view={view} localNames={localNames} busy={busy} send={send} onForce={(ref, problem) => setDlg({ kind: 'force', ref, problem })} onClose={() => setDlg(null)} />}
    </aside>
  )
}

type SectionProps = { id: SectionId; title: string; open: boolean; onFold: (id: SectionId) => void; extra?: ReactNode; children: ReactNode }

/** One folding part of the left column: a header with a count that opens and closes it. */
function Section({ id, title, open, onFold, extra, children }: SectionProps) {
  return (
    <div className="ws-sec" data-testid={`sec-${id}`} data-open={open}>
      <div className="ws-sec-bar">
        <button type="button" className="lbl ws-sec-head" data-testid={`sec-${id}-fold`} aria-expanded={open} aria-controls={`sec-body-${id}`} aria-label={t('sec.fold', { name: title })} onClick={() => onFold(id)}>
          <svg className="ws-chev" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M3 1.5 7 5 3 8.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          <span>{title}</span>
        </button>
        {open && extra}
      </div>
      {open && <div id={`sec-body-${id}`} className="ws-sec-body">{children}</div>}
    </div>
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
