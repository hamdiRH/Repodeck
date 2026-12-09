import { useEffect, useState } from 'react'
import { t } from '../i18n'
import { countOf, durationText, entryText, newestFirst, type Entry } from '../activity'
import { useActivity } from '../useActivity'
import { when } from './HistoryPanel'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
type Props = { path: string; ask: Ask; onClose: () => void; onConsole: (command: string) => void }

/** Every Git command Repodeck ran, with how it ended (board: Workspace v2, activity drawer). */
export function ActivityDrawer({ path, ask, onClose, onConsole }: Props) {
  const [shown, setShown] = useState<number[]>([])
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const act = useActivity(path, true, shown, ask)
  useEffect(() => { setShown([]); setNote(null) }, [path])
  useEffect(() => {
    if (!note) return
    const id = setTimeout(() => setNote(null), 2500)
    return () => clearTimeout(id)
  }, [note])
  const list = newestFirst(act.entries)
  const toggle = (id: number) => setShown((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); setNote({ ok: true, text: t('activity.copied') }) } catch { setNote({ ok: false, text: t('activity.copyFailed') }) }
  }
  const now = Date.now()
  return (
    <section className="card activity" aria-label={t('activity.title')} data-testid="activity">
      <div className="row">
        <h2 className="grow" id="activity-title">{t('activity.title')}</h2>
        <span className="muted small" data-testid="activity-count">{t('activity.summary', { n: act.entries.length, running: countOf(act.entries, 'running'), failed: countOf(act.entries, 'failed') })}</span>
        {note && <span className={note.ok ? 'ok small' : 'bad small'} role="status" data-testid="activity-note">{note.text}</span>}
        <button type="button" className="btn sm" data-testid="activity-copy-all" disabled={act.entries.length === 0} onClick={() => void act.logText().then((text) => copy(text))}>{t('activity.copyAll')}</button>
        <button type="button" className="btn sm" data-testid="activity-clear" disabled={act.entries.length === 0} onClick={() => { setShown([]); void act.clear() }}>{t('activity.clear')}</button>
        <button type="button" className="btn sm" data-testid="activity-close" onClick={onClose}>{t('activity.close')}</button>
      </div>
      {act.error && <p className="bad small" role="alert" data-testid="activity-error">{t('activity.error', { reason: act.error })}</p>}
      {list.length === 0 && !act.error && <p className="muted" data-testid="activity-empty">{t('activity.empty')}</p>}
      <ul className="activity-list" aria-label={t('activity.list')}>
        {list.map((e) => <Row key={e.id} e={e} now={now} open={shown.includes(e.id)} output={act.outputs[e.id]} onToggle={() => toggle(e.id)} onStop={() => void act.stop(e.id)} onCopy={(text) => void copy(text)} onConsole={onConsole} />)}
      </ul>
    </section>
  )
}

function Row({ e, now, open, output, onToggle, onStop, onCopy, onConsole }: { e: Entry; now: number; open: boolean; output: string | undefined; onToggle: () => void; onStop: () => void; onCopy: (text: string) => void; onConsole: (command: string) => void }) {
  const tone = e.status === 'failed' ? 'bad' : e.status === 'running' ? 'warn' : e.status === 'ok' ? 'ok' : 'muted'
  return (
    <li className="activity-row" data-testid="activity-row" data-id={e.id} data-status={e.status}>
      <div className="activity-head">
        <span className={`activity-status ${tone}`} data-testid="activity-status">{t(`activity.status.${e.status}` as 'activity.status.ok')}</span>
        <button type="button" className="activity-cmd mono" data-testid="activity-toggle" aria-expanded={open} aria-label={t(open ? 'activity.hide' : 'activity.show', { command: e.command })} onClick={onToggle}>{e.command}</button>
        <span className="muted small" title={e.started} data-testid="activity-time">{e.started === '' ? '' : when(e.started, now)}</span>
        <span className="muted small mono" data-testid="activity-duration">{durationText(e.ms)}</span>
        {e.status === 'running' && <button type="button" className="btn-danger sm" data-testid="activity-stop" onClick={onStop}>{t('activity.stop')}</button>}
      </div>
      {open && (
        <div className="activity-body">
          <pre className="activity-out mono small" tabIndex={0} role="log" aria-live="off" aria-label={t('activity.output', { command: e.command })} data-testid="activity-output">{output === undefined ? t('activity.loading') : output === '' ? t('activity.noOutput') : output}</pre>
          <div className="row">
            <button type="button" className="btn sm" data-testid="activity-copy" onClick={() => onCopy(entryText(e, output ?? ''))}>{t('activity.copy')}</button>
            <button type="button" className="btn sm" data-testid="activity-console" onClick={() => onConsole(e.command)}>{t('activity.console')}</button>
          </div>
        </div>
      )}
    </li>
  )
}
