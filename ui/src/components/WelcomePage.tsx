import { useEffect, useRef, useState } from 'react'
import { parseState, type AppState } from '../api/state'
import { saveBody, type Draft } from '../addAccount'
import { parseDashInfo, type Tool } from '../dashboard'
import { t, tn } from '../i18n'
import { LANGS } from '../settings'
import { STEPS, canContinueCheck, checkRows, isLast, nextStep, prevStep, type CheckRow, type StepId } from '../welcome'
import { initialOf } from '../graph'
import { Avatar } from './Avatar'
import { AddAccountDialog } from './AddAccountDialog'
import { ScanDialog } from './ScanDialog'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
type Props = { state: AppState; ask: Ask; refresh: () => Promise<void>; onDone: () => void }

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e))
const NAMES = { git: 'wel.git', gh: 'wel.gh', gcm: 'wel.gcm' } as const
const NOTES = { git: 'wel.git.d', gh: 'wel.gh.d', gcm: 'wel.gcm.d' } as const

/** First run (board: Welcome): four steps, every one can be skipped. Nothing here is stored until you choose it. */
export function WelcomePage({ state, ask, refresh, onDone }: Props) {
  const [step, setStep] = useState<StepId>('welcome')
  const [tools, setTools] = useState<Tool[] | null>(null)
  const [adding, setAdding] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [problem, setProblem] = useState('')
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const look = async () => {
    setTools(null)
    try {
      const info = parseDashInfo(await ask('dashboard-info'))
      if (alive.current) setTools(info.tools)
    } catch {
      if (alive.current) setTools([]) // an engine that cannot say: nothing is marked missing
    }
  }
  useEffect(() => { if (step === 'check' && tools === null) void look() }, [step])

  const guard = async (work: () => Promise<unknown>) => {
    setProblem('')
    try { await work() } catch (e) { if (alive.current) setProblem(reason(e)) }
  }
  const finish = () => guard(async () => { await ask('welcome-done'); await refresh().catch(() => undefined); onDone() })
  const save = async (d: Draft) => {
    try {
      const res = await ask('save', saveBody(d))
      if (d.makeDefault) {
        const made = parseState(res).accounts.find((a) => a.username.toLowerCase() === d.username.trim().toLowerCase())
        if (made) await ask('default', { id: made.id })
      }
    } finally {
      await refresh()
    }
  }

  const rows = checkRows(tools ?? [])
  const go = (to: StepId) => { setProblem(''); setStep(to) }
  const idx = STEPS.findIndex((x) => x.id === step)

  return (
    <div className="wel" data-testid="welcome" data-step={step}>
      <aside className="wel-side" aria-hidden="true">
        <svg width="72" height="72" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="rgba(255,255,255,0.16)" /><path d="M20 49V15h14a9 9 0 0 1 0 18H20M30 33l15 16" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        <div className="wel-big">{t('wel.title')}</div>
        <div className="wel-tag">{t('wel.tagline')}</div>
        <span className="spacer" />
        <svg width="100%" height="150" viewBox="0 0 420 150" style={{ opacity: 0.9 }}><path d="M20 110H400" stroke="rgba(255,255,255,0.5)" strokeWidth="3" strokeLinecap="round" /><path d="M120 110c40 0 40-60 80-60h120" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" />{[[60, 110], [120, 110], [200, 50], [270, 50], [340, 50], [360, 110]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="8" fill="#fff" />)}</svg>
      </aside>

      <div className="wel-main">
        <ol className="wel-steps" aria-label={t('wel.steps')}>
          {STEPS.map((s, i) => (
            <li key={s.id} className={`wel-step ${i < idx ? 'done' : i === idx ? 'on' : ''}`} aria-current={i === idx ? 'step' : undefined} data-testid={`wel-step-${s.id}`}>
              <i aria-hidden="true">{i < idx ? '✓' : i + 1}</i>{t(s.label)}
            </li>
          ))}
        </ol>

        {step === 'welcome' && (
          <div className="wel-body">
            <div><h1>{t('wel.title')}</h1><p className="muted">{t('wel.intro')}</p></div>
            <PrivateCard />
          </div>
        )}

        {step === 'check' && (
          <div className="wel-body">
            <div><h1>{t('wel.check.title')}</h1><p className="muted">{t('wel.check.blurb')}</p></div>
            {tools === null ? <p className="muted" role="status" data-testid="wel-checking">{t('wel.checking')}</p> : (
              <div className="wel-checks">{rows.map((r) => <CheckItem key={r.id} row={r} />)}</div>
            )}
            {tools !== null && !canContinueCheck(rows) && <p className="bad" role="alert" data-testid="wel-gitneeded">{t('wel.gitneeded')} <button type="button" className="btn" data-testid="wel-again" onClick={() => void look()}>{t('wel.again')}</button></p>}
            <PrivateCard />
            <label className="row wel-check-box">
              <input type="checkbox" data-testid="wel-autostart" checked={state.autostart}
                onChange={(e: { target: { checked: boolean } }) => void guard(async () => { await ask('autostart', { all: e.target.checked }); await refresh() })} />
              {t('wel.autostart')}
            </label>
            <label className="row wel-check-box">
              <input type="checkbox" data-testid="wel-autoupdate" checked={state.updateAuto}
                onChange={(e: { target: { checked: boolean } }) => void guard(async () => { await ask('update-auto', { all: e.target.checked }); await refresh() })} />
              {t('wel.autoupdate')}
            </label>
          </div>
        )}

        {step === 'account' && (
          <div className="wel-body">
            <div><h1>{t('wel.account.title')}</h1><p className="muted">{t('wel.account.blurb')}</p></div>
            {state.accounts.length > 0 && (
              <ul className="wel-list" aria-label={t('wel.account.added')} data-testid="wel-accounts">
                {state.accounts.map((a) => (
                  <li key={a.id} className="wel-item"><Avatar username={a.username} color={a.color} initial={initialOf(a.label || a.username)} /><div><b>{a.label}</b><div className="muted">@{a.username}</div></div></li>
                ))}
              </ul>
            )}
            <div><button type="button" className={state.accounts.length ? 'btn' : 'btn-primary'} data-testid="wel-add-account" onClick={() => setAdding(true)}>{t(state.accounts.length ? 'wel.account.another' : 'wel.account.add')}</button></div>
          </div>
        )}

        {step === 'projects' && (
          <div className="wel-body">
            <div><h1>{t('wel.projects.title')}</h1><p className="muted">{t('wel.projects.blurb')}</p></div>
            <p data-testid="wel-projects">{state.projects.length ? tn('wel.projects.found', state.projects.length) : t('wel.projects.none')}</p>
            <div><button type="button" className={state.projects.length ? 'btn' : 'btn-primary'} data-testid="wel-scan" onClick={() => setScanning(true)}>{t('wel.projects.scan')}</button></div>
          </div>
        )}

        {problem && <p className="bad" role="alert" data-testid="wel-error">{t('wel.error', { reason: problem })}</p>}
        <span className="spacer" />
        <div className="row wel-foot">
          <div className="seg" role="group" aria-label={t('set.lang')}>
            {LANGS.map((x) => <button key={x.id} type="button" className="btn" aria-pressed={(state.lang || 'en') === x.id} disabled={!x.ready} data-testid={`wel-lang-${x.id}`}
              onClick={() => void guard(async () => { await ask('lang', { lang: x.id }); await refresh() })}>{x.label}</button>)}
          </div>
          <span className="spacer" />
          <button type="button" className="btn ghost" data-testid="wel-skip" onClick={() => void finish()}>{t('wel.skip')}</button>
          {idx > 0 && <button type="button" className="btn ghost" data-testid="wel-back" onClick={() => go(prevStep(step))}>{t('wel.back')}</button>}
          {isLast(step)
            ? <button type="button" className="btn-primary" data-testid="wel-finish" onClick={() => void finish()}>{t('wel.finish')}</button>
            : <button type="button" className="btn-primary" data-testid="wel-next" disabled={step === 'check' && (tools === null || !canContinueCheck(rows))} onClick={() => go(nextStep(step))}>{t(step === 'welcome' ? 'wel.start' : 'wel.continue')}</button>}
        </div>
      </div>

      {adding && <AddAccountDialog existing={state.accounts.map((a) => a.username)} ask={ask} save={save} onClose={() => setAdding(false)} onScan={() => { setAdding(false); setScanning(true) }} />}
      {scanning && <ScanDialog initialFolders={state.folders} initialDepth={state.scanDepth} ask={ask} onScanned={() => { void refresh() }} onClose={() => setScanning(false)} />}
    </div>
  )
}

function PrivateCard() {
  return <div className="card wel-private"><span aria-hidden="true">🔒</span><div><b>{t('wel.private.title')}</b><p className="muted">{t('wel.private.d')}</p></div></div>
}

function CheckItem({ row }: { row: CheckRow }) {
  const tone = row.found ? 'ok' : row.optional ? 'warn' : 'bad'
  return (
    <div className={`wel-chk ${tone}`} data-testid={`wel-${row.id}`} data-found={row.found}>
      <div className="wel-ic" aria-hidden="true">{row.found ? '✓' : '!'}</div>
      <div className="wel-chk-t">
        <b>{t(NAMES[row.id])}</b>{row.optional && row.id !== 'gcm' && <span className="muted"> · {t('wel.optional')}</span>}
        {row.found && row.detail ? <div className="muted mono small" data-testid={`wel-detail-${row.id}`}>{row.detail}</div> : <div className="muted small">{t(NOTES[row.id])}</div>}
      </div>
      {row.found
        ? <span className="pill ok">{t('wel.found')}</span>
        : <a className="btn" href={row.help} target="_blank" rel="noopener noreferrer" data-testid={`wel-help-${row.id}`}>{t('wel.install')}</a>}
    </div>
  )
}
