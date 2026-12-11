import { useState } from 'react'
import type { ReactNode } from 'react'
import { t, tn } from '../i18n'
import { CHANGE_TONE, codeText, type Change, type WorkView } from '../workspace'
import { codeIn, paths, rowsOf, stagedOf, unstagedOf, type Row, type Side } from '../changes'
import { writeGit } from '../recover'
import { ConfirmDialog } from './ConfirmDialog'
import { toNotice } from './ToolButtons'
import type { NoticeData } from './Notice'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
type Props = { view: WorkView; path: string; ask: Ask; file: string; side: Side | ''; onOpen: (file: string, side: Side | '') => void; onChanged: () => void; onNotice: (n: NoticeData) => void }
type Doomed = { files: Change[]; label: string }

/** Unstaged files and Staged files, like GitKraken. Each list folds, scrolls on its own and moves files with one click. */
export function ChangesLists({ view, path, ask, file, side, onOpen, onChanged, onNotice }: Props) {
  const [shut, setShut] = useState<ReadonlySet<Side>>(new Set())
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [doomed, setDoomed] = useState<Doomed | null>(null)
  const un = unstagedOf(view.changes)
  const st = stagedOf(view.changes)
  const unRows = rowsOf(un)
  const toggle = (s: Side) => setShut((x) => { const n = new Set(x); if (n.has(s)) n.delete(s); else n.add(s); return n })
  const toggleGroup = (d: string) => setOpen((x) => { const n = new Set(x); if (n.has(d)) n.delete(d); else n.add(d); return n })

  const move = async (op: 'stage' | 'unstage', files: Change[]) => {
    if (busy || files.length === 0) return
    setBusy(true)
    const o = await writeGit(ask, 'git-do', path, view, { op, files: paths(files) })
    setBusy(false)
    if (!o.ok) onNotice(toNotice(o))
    onChanged()
  }
  const discard = async () => {
    if (!doomed) return
    const o = await writeGit(ask, 'git-discard', path, view, { files: paths(doomed.files) })
    if (!o.ok) throw new Error(o.reason || o.problem?.title || '')
    onNotice(toNotice(o))
    onChanged()
  }
  const canDiscard = view.operation === ''

  const tone = (c: Change, s: Side) => `mono code ${CHANGE_TONE[codeIn(c, s)] ?? 'muted'}`
  const fileRow = (c: Change, s: Side, key: string) => {
    const mine = c.path === file && side === s
    const conflict = c.code === 'U'
    return (
      <li key={key} className={mine ? 'chg-row on' : 'chg-row'} data-testid="ws-change" data-side={s} data-code={codeIn(c, s)}>
        <button type="button" className="ws-file" aria-pressed={mine} onClick={() => onOpen(mine ? '' : c.path, mine ? '' : s)} title={conflict ? t('chg.conflict') : c.orig ? t('ws.renamed', { from: c.orig }) : t(codeText(codeIn(c, s)))}>
          <span className={tone(c, s)}>{codeIn(c, s)}</span>
          <span className="mono small chg-name">{c.path}</span>
          {s === 'staged' && c.unstaged && <span className="pill small" data-testid="chg-partly" title={t('chg.partly')}>+</span>}
        </button>
        {!conflict && (
          <span className="chg-actions">
            {s === 'unstaged' && canDiscard && <button type="button" className="btn sm" data-testid="discard-file" aria-label={t('chg.discard.aria', { file: c.path })} title={t('chg.discard')} disabled={busy} onClick={() => setDoomed({ files: [c], label: c.path })}>↺</button>}
            {s === 'unstaged'
              ? <button type="button" className="btn sm" data-testid="stage-file" aria-label={t('chg.stage.aria', { file: c.path })} title={t('chg.stage')} disabled={busy} onClick={() => void move('stage', [c])}>+</button>
              : <button type="button" className="btn sm" data-testid="unstage-file" aria-label={t('chg.unstage.aria', { file: c.path })} title={t('chg.unstage')} disabled={busy} onClick={() => void move('unstage', [c])}>−</button>}
          </span>
        )}
      </li>
    )
  }
  const groupRow = (r: Extract<Row, { kind: 'group' }>) => {
    const shown = open.has(r.dir)
    return (
      <li key={`g:${r.dir}`} className="chg-group" data-testid="chg-group" data-dir={r.dir}>
        <div className="chg-row">
          <button type="button" className="ws-file" aria-expanded={shown} aria-label={t('chg.group.show.aria', { dir: r.dir })} data-testid="chg-group-toggle" onClick={() => toggleGroup(r.dir)}>
            <svg className="ws-chev" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M3 1.5 7 5 3 8.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
            <span className="mono code muted">?</span>
            <span className="mono small chg-name">{r.dir}/</span>
            <span className="muted small" data-testid="chg-group-count">{t('chg.group.n', { n: r.files.length })}</span>
          </button>
          <span className="chg-actions">
            {canDiscard && <button type="button" className="btn sm" data-testid="discard-group" aria-label={t('chg.group.discard.aria', { n: r.files.length, dir: r.dir })} title={t('chg.discard')} disabled={busy} onClick={() => setDoomed({ files: r.files, label: `${r.dir}/` })}>↺</button>}
            <button type="button" className="btn sm" data-testid="stage-group" aria-label={t('chg.group.stage.aria', { n: r.files.length, dir: r.dir })} title={t('chg.stage')} disabled={busy} onClick={() => void move('stage', r.files)}>+</button>
          </span>
        </div>
        {shown && <ul className="chg-sub">{r.files.map((c) => fileRow(c, 'unstaged', `f:${c.path}`))}</ul>}
      </li>
    )
  }

  const head = (s: Side, list: Change[], action: ReactNode) => {
    const closed = shut.has(s)
    return (
      <div className="chg-head row" data-testid={`chg-head-${s}`}>
        <button type="button" className="chg-fold" aria-expanded={!closed} aria-label={t('chg.fold', { name: t(s === 'staged' ? 'chg.staged' : 'chg.unstaged') })} data-testid={`chg-fold-${s}`} onClick={() => toggle(s)}>
          <svg className={closed ? 'ws-chev' : 'ws-chev open'} width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M3 1.5 7 5 3 8.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          <h3 data-testid={`chg-title-${s}`}>{tn(s === 'staged' ? 'chg.staged.n' : 'chg.unstaged.n', list.length)}</h3>
        </button>
        <span className="grow" />
        {action}
      </div>
    )
  }
  const hint = unRows.some((r) => r.kind === 'group')
  return (
    <div className="chg" data-testid="chg">
      <section className="chg-sec" data-testid="chg-unstaged" aria-label={t('chg.unstaged')}>
        {head('unstaged', un, un.length > 0 && <button type="button" className="btn sm" data-testid="stage-all" disabled={busy || un.every((c) => c.code === 'U')} onClick={() => void move('stage', un.filter((c) => c.code !== 'U'))}>{t('chg.stageAll')}</button>)}
        {!shut.has('unstaged') && (un.length === 0 ? <p className="muted small chg-none" data-testid="chg-none-unstaged">{t('chg.none.unstaged')}</p> : (
          <>
            <ul className="chg-list" data-testid="ws-changes">{unRows.map((r) => (r.kind === 'group' ? groupRow(r) : fileRow(r.change, 'unstaged', `u:${r.change.path}`)))}</ul>
            {hint && <p className="muted small" data-testid="chg-ignore-hint">{t('chg.group.hint')}</p>}
          </>
        ))}
      </section>
      <section className="chg-sec" data-testid="chg-staged" aria-label={t('chg.staged')}>
        {head('staged', st, st.length > 0 && <button type="button" className="btn sm" data-testid="unstage-all" disabled={busy} onClick={() => void move('unstage', st)}>{t('chg.unstageAll')}</button>)}
        {!shut.has('staged') && (st.length === 0 ? <p className="muted small chg-none" data-testid="chg-none-staged">{t('chg.none.staged')}</p> : (
          <ul className="chg-list" data-testid="ws-staged">{st.map((c) => fileRow(c, 'staged', `s:${c.path}`))}</ul>
        ))}
      </section>
      {doomed && (
        <ConfirmDialog
          title={doomed.files.length === 1 ? t('chg.discard.title', { file: doomed.label }) : t('chg.discard.title.many', { n: doomed.files.length })}
          body={doomed.files.length === 1 ? (doomed.files[0]!.staged ? t('chg.discard.body.staged') : doomed.files[0]!.y === '?' ? t('chg.discard.body.new') : t('chg.discard.body')) : t('chg.discard.body.new')}
          confirm={t('chg.discard.go')} cancel={t('branch.cancel')} failed={(reason) => t('branch.failed', { reason })} onConfirm={discard} onClose={() => setDoomed(null)} />
      )}
    </div>
  )
}
