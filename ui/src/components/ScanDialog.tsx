import { useEffect, useRef, useState } from 'react'
import { t, tn } from '../i18n'
import { BrowseButton } from './BrowseDialog'
import { startFolder } from '../browse'
import { MAX_DEPTH, MIN_DEPTH, addFolder, clampDepth, leaf, parseProgress, parseResult, type ScanProgress, type ScanResult } from '../scan'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
type Props = { initialFolders: string[]; initialDepth: number; ask: Ask; onScanned: (r: ScanResult) => void; onClose: () => void }
type Phase = { kind: 'idle' } | { kind: 'running' } | { kind: 'done'; result: ScanResult } | { kind: 'failed'; reason: string }

const SHOWN = 5

/** Scan folders: choose folders and depth, scan, watch progress, see what is new. Read only. */
export function ScanDialog({ initialFolders, initialDepth, ask, onScanned, onClose }: Props) {
  const [folders, setFolders] = useState<string[]>(initialFolders)
  const [depth, setDepth] = useState(clampDepth(initialDepth))
  const [input, setInput] = useState('')
  const [inputErr, setInputErr] = useState<'relative' | 'duplicate' | ''>('')
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })
  const [progress, setProgress] = useState<ScanProgress>({ running: false, visited: 0, found: 0, folder: '' })
  const alive = useRef(true)
  const running = phase.kind === 'running'

  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !running) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, running])
  // while the scan runs, ask the engine how far it is
  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => {
      ask('scan-progress').then((r) => { if (alive.current) setProgress(parseProgress(r)) }, () => undefined)
    }, 300)
    return () => window.clearInterval(id)
  }, [running, ask])

  const add = (value: string = input) => {
    const r = addFolder(folders, value)
    if (!r.ok) { if (r.reason !== 'empty') setInputErr(r.reason); return }
    setFolders(r.folders)
    setInput('')
    setInputErr('')
  }
  const start = async () => {
    setPhase({ kind: 'running' })
    setProgress({ running: true, visited: 0, found: 0, folder: '' })
    try {
      const res = await ask('scan', { folders, depth })
      const result = parseResult(res)
      if (!alive.current) return
      setPhase({ kind: 'done', result })
      onScanned(result)
    } catch (e) {
      if (alive.current) setPhase({ kind: 'failed', reason: e instanceof Error ? e.message : String(e) })
    }
  }

  return (
    <div className="modal-backdrop">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="scan-title" data-testid="scan-dialog">
        <div className="modal-head"><h2 id="scan-title">{t('scan.title')}</h2></div>
        <div className="modal-body">
          <p className="muted">{t('scan.intro')}</p>
          <div className="field">
            <span id="scan-folders-label">{t('scan.folders')}</span>
            {folders.length === 0 && <small className="muted" data-testid="scan-none">{t('scan.none')}</small>}
            <ul className="folder-list" aria-labelledby="scan-folders-label" data-testid="scan-folders">
              {folders.map((f) => (
                <li key={f} className="folder-row" data-testid="scan-folder">
                  <span className="mono">{f}</span>
                  <button type="button" className="btn" disabled={running} aria-label={t('scan.remove.aria', { folder: f })} onClick={() => setFolders(folders.filter((x) => x !== f))}>{t('scan.remove')}</button>
                </li>
              ))}
            </ul>
          </div>
          <label className="field">
            <span>{t('scan.add.label')}</span>
            <div className="row">
              <input data-testid="scan-input" className="grow" value={input} disabled={running} autoComplete="off" spellCheck={false} aria-invalid={inputErr !== ''}
                onChange={(e: { target: { value: string } }) => { setInput(e.target.value); setInputErr('') }}
                onKeyDown={(e: { key: string }) => { if (e.key === 'Enter') add() }} />
              <BrowseButton mode="folder" start={startFolder(input, 'folder')} ask={ask} disabled={running} testid="scan-browse" label={t('scan.browse.aria')} onPick={(p) => add(p)} />
              <button type="button" className="btn" data-testid="scan-add" disabled={running} onClick={() => add()}>{t('scan.add')}</button>
            </div>
            <small className={inputErr ? 'bad' : 'muted'} data-testid="scan-input-hint">{inputErr ? t(inputErr === 'relative' ? 'scan.err.relative' : 'scan.err.duplicate') : t('scan.add.hint')}</small>
          </label>
          <label className="field">
            <span>{t('scan.depth')}</span>
            <select data-testid="scan-depth" value={depth} disabled={running} onChange={(e: { target: { value: string } }) => setDepth(clampDepth(Number(e.target.value)))}>
              {Array.from({ length: MAX_DEPTH - MIN_DEPTH + 1 }, (_, i) => MIN_DEPTH + i).map((n) => <option key={n} value={n}>{tn('scan.depth.option', n)}</option>)}
            </select>
            <small className="muted">{t('scan.depth.hint')}</small>
          </label>

          {running && (
            <div className="card" role="status" data-testid="scan-progress">
              <div>{progress.folder ? t('scan.running', { folder: progress.folder }) : t('scan.wait')}</div>
              <div className="muted">{t('scan.progress', { visited: progress.visited.toLocaleString('en-US'), found: progress.found })}</div>
            </div>
          )}
          {phase.kind === 'failed' && <p className="bad" role="alert" data-testid="scan-error">{t('scan.failed', { reason: phase.reason })}</p>}
          {phase.kind === 'done' && (
            <div className="card" role="status" data-testid="scan-result">
              <strong>{t('scan.done', { added: phase.result.added, total: phase.result.total })}</strong>
              {phase.result.addedPaths.length > 0 && (
                <>
                  <span className="muted">{t('scan.new')}</span>
                  <ul className="folder-list">
                    {phase.result.addedPaths.slice(0, SHOWN).map((p) => <li key={p} className="mono" title={p} data-testid="scan-new">{leaf(p)}</li>)}
                  </ul>
                  {phase.result.addedPaths.length > SHOWN && <span className="muted">{t('scan.more', { n: phase.result.addedPaths.length - SHOWN })}</span>}
                </>
              )}
            </div>
          )}
        </div>
        <div className="modal-foot">
          <span className="spacer" />
          <button type="button" className="btn" data-testid="scan-close" disabled={running} onClick={onClose}>{t('scan.close')}</button>
          <button type="button" className="btn-primary" data-testid="scan-start" disabled={running || folders.length === 0} onClick={() => void start()}>{t('scan.start')}</button>
        </div>
      </div>
    </div>
  )
}
