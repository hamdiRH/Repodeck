import { useEffect, useRef, useState } from 'react'
import { parseListing, type Listing } from '../browse'
import { t } from '../i18n'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
type Props = { mode: 'folder' | 'file'; start: string; ask: Ask; onPick: (path: string) => void; onClose: () => void }

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e))
const EMPTY: Listing = { path: '', parent: '', entries: [], roots: true, truncated: false }

/** Folder and file chooser. It reads through the engine, so it works the same in the app and in a browser. Typing a path still works elsewhere. */
export function BrowseDialog({ mode, start, ask, onPick, onClose }: Props) {
  const [list, setList] = useState<Listing>(EMPTY)
  const [typed, setTyped] = useState(start)
  const [loading, setLoading] = useState(true)
  const [problem, setProblem] = useState('')
  const [chosen, setChosen] = useState('')
  const alive = useRef(true)
  const seq = useRef(0)

  const open = async (path: string) => {
    const mine = ++seq.current // a newer request makes this one stale, so a slow first listing cannot overwrite what the person typed
    setLoading(true)
    setProblem('')
    try {
      const l = parseListing(await ask('browse', { path, files: mode === 'file' }))
      if (!alive.current || mine !== seq.current) return
      setList(l)
      setTyped(l.path)
      setChosen('')
    } catch (e) {
      if (alive.current && mine === seq.current) setProblem(reason(e))
    } finally {
      if (alive.current && mine === seq.current) setLoading(false)
    }
  }
  useEffect(() => {
    alive.current = true
    void open(start)
    return () => { alive.current = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    // runs before the dialog underneath, so Escape closes only this window
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose() } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const canGoUp = !list.roots
  const result = mode === 'folder' ? list.path : chosen

  return (
    <div className="modal-backdrop top">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="browse-title" data-testid="browse-dialog" data-path={list.path}>
        <div className="modal-head"><h2 id="browse-title">{t(mode === 'folder' ? 'browse.title.folder' : 'browse.title.file')}</h2></div>
        <div className="modal-body">
          <div className="row">
            <button type="button" className="btn" data-testid="browse-up" disabled={!canGoUp || loading} onClick={() => void open(list.parent)}>{t('browse.up')}</button>
            <input className="grow" data-testid="browse-path" aria-label={t('browse.path')} value={typed} autoComplete="off" spellCheck={false}
              onChange={(e: { target: { value: string } }) => setTyped(e.target.value)} onKeyDown={(e: { key: string }) => { if (e.key === 'Enter') void open(typed) }} />
            <button type="button" className="btn" data-testid="browse-go" disabled={loading} onClick={() => void open(typed)}>{t('browse.go')}</button>
          </div>
          {problem && <p className="bad" role="alert" data-testid="browse-error">{t('browse.error', { reason: problem })}</p>}
          {list.roots && !problem && <small className="muted">{t('browse.roots')}</small>}
          <ul className="browse-list" data-testid="browse-list" aria-busy={loading}>
            {list.entries.map((e) => (
              <li key={e.path}>
                <button type="button" className={e.dir ? 'browse-item' : chosen === e.path ? 'browse-item on' : 'browse-item'} data-testid={e.dir ? 'browse-dir' : 'browse-file'} data-path={e.path} aria-pressed={e.dir ? undefined : chosen === e.path}
                  onClick={() => (e.dir ? void open(e.path) : setChosen(e.path))}>
                  <span aria-hidden="true">{e.dir ? '📁' : '📄'}</span> <span>{e.name}</span>
                </button>
              </li>
            ))}
          </ul>
          {!loading && !problem && list.entries.length === 0 && !list.roots && <small className="muted" data-testid="browse-empty">{t(mode === 'folder' ? 'browse.empty.folder' : 'browse.empty.file')}</small>}
          {list.truncated && <small className="muted" data-testid="browse-truncated">{t('browse.truncated')}</small>}
          <small className="muted mono" data-testid="browse-selected">{result ? t('browse.selected', { path: result }) : t(mode === 'folder' ? 'browse.selected.none.folder' : 'browse.selected.none.file')}</small>
        </div>
        <div className="modal-foot">
          <span className="spacer" />
          <button type="button" className="btn" data-testid="browse-cancel" onClick={onClose}>{t('browse.cancel')}</button>
          <button type="button" className="btn-primary" data-testid="browse-use" disabled={result === ''} onClick={() => onPick(result)}>{t(mode === 'folder' ? 'browse.use.folder' : 'browse.use.file')}</button>
        </div>
      </div>
    </div>
  )
}

/** A "Browse" button that opens the chooser and hands back the chosen path. */
export function BrowseButton({ mode, start, ask, onPick, disabled, testid, label, text }: { mode: 'folder' | 'file'; start: string; ask: Ask; onPick: (path: string) => void; disabled?: boolean; testid: string; label: string; text?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="btn" data-testid={testid} disabled={disabled} aria-label={label} onClick={() => setOpen(true)}>{text ?? t('browse.button')}</button>
      {open && <BrowseDialog mode={mode} start={start} ask={ask} onPick={(p) => { setOpen(false); onPick(p) }} onClose={() => setOpen(false)} />}
    </>
  )
}
