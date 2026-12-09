import { useEffect, useRef, useState } from 'react'
import { t, tn } from '../i18n'
import { parsePatchAnswer, patchFileProblem, toBase64 } from '../console'
import { ProblemText, type NoticeData } from './Notice'
import type { WorkView } from '../workspace'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
type Props = { view: WorkView; path: string; ask: Ask; onChanged: () => void; onNotice: (n: NoticeData) => void; onClose: () => void }
type Check = { kind: 'none' } | { kind: 'checking' } | { kind: 'ok'; files: string[] } | { kind: 'bad'; title: string; help: string; details: string } | { kind: 'error'; reason: string }

/** Apply a patch file (for example one that Claude made) to the working folder: check first, then apply. Nothing is committed. */
export function PatchDialog({ view, path, ask, onChanged, onNotice, onClose }: Props) {
  const [name, setName] = useState('')
  const [data, setData] = useState('')
  const [pickProblem, setPickProblem] = useState<string>('')
  const [check, setCheck] = useState<Check>({ kind: 'none' })
  const [busy, setBusy] = useState(false)
  const [fail, setFail] = useState<Check | null>(null)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const send = (op: string, encoded: string, file: string) => ask('git-patch', { path, git: { op, patch: encoded, name: file, branch: view.branch, operation: view.operation } })

  const choose = async (file: File | undefined) => {
    setFail(null)
    setCheck({ kind: 'none' })
    setData('')
    setPickProblem('')
    if (!file) { setName(''); return }
    setName(file.name)
    const problem = patchFileProblem(file.name, file.size)
    if (problem) { setPickProblem(t(problem)); return }
    setCheck({ kind: 'checking' })
    try {
      const encoded = toBase64(new Uint8Array(await file.arrayBuffer()))
      if (!alive.current) return
      setData(encoded)
      const res = parsePatchAnswer(await send('check', encoded, file.name))
      if (!alive.current) return
      setCheck(res.problem ? { kind: 'bad', ...res.problem } : { kind: 'ok', files: res.files })
    } catch (e) {
      if (alive.current) setCheck({ kind: 'error', reason: e instanceof Error ? e.message : String(e) })
    }
  }

  const apply = async () => {
    setBusy(true)
    setFail(null)
    try {
      const res = parsePatchAnswer(await send('', data, name))
      if (!alive.current) return
      if (res.problem) { setFail({ kind: 'bad', ...res.problem }); return }
      onNotice({ tone: 'good', text: res.message, problem: null })
      onChanged()
      onClose()
    } catch (e) {
      if (alive.current) setFail({ kind: 'error', reason: e instanceof Error ? e.message : String(e) })
    } finally {
      if (alive.current) setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="patch-title" data-testid="patch-dialog">
        <h2 id="patch-title" className="modal-title">{t('patch.title')}</h2>
        <p className="muted">{t('patch.body')}</p>
        <label htmlFor="patch-file" className="field-label">{t('patch.choose')}</label>
        <input id="patch-file" type="file" accept=".patch,.diff,.txt" data-testid="patch-file" disabled={busy} onChange={(e: { target: { files: FileList | null } }) => void choose(e.target.files?.[0])} />
        {pickProblem && <p className="bad" role="alert" data-testid="patch-pick-problem">{pickProblem}</p>}
        {check.kind === 'checking' && <p className="muted" role="status" data-testid="patch-checking">{t('patch.checking')}</p>}
        {check.kind === 'ok' && (
          <div data-testid="patch-ok">
            <p className="ok">{tn('patch.ok', check.files.length, { n: check.files.length })}</p>
            <ul className="folder-list" data-testid="patch-files">{check.files.map((f) => <li key={f} className="folder-row"><span className="mono small">{f}</span></li>)}</ul>
          </div>
        )}
        {check.kind === 'bad' && <div role="alert" data-testid="patch-bad"><ProblemText p={{ title: check.title, help: check.help, details: check.details, fixes: [] }} /></div>}
        {check.kind === 'error' && <p className="bad" role="alert" data-testid="patch-bad">{t('branch.failed', { reason: check.reason })}</p>}
        {fail && (fail.kind === 'bad' ? <div role="alert" data-testid="patch-fail"><ProblemText p={{ title: fail.title, help: fail.help, details: fail.details, fixes: [] }} /></div> : fail.kind === 'error' ? <p className="bad" role="alert" data-testid="patch-fail">{t('branch.failed', { reason: fail.reason })}</p> : null)}
        <div className="modal-foot">
          <span className="spacer" />
          <button type="button" className="btn" data-testid="patch-cancel" autoFocus disabled={busy} onClick={onClose}>{t('branch.cancel')}</button>
          <button type="button" className="btn-primary" data-testid="patch-apply" disabled={busy || check.kind !== 'ok'} onClick={() => void apply()}>{busy ? t('commit.working') : t('patch.apply')}</button>
        </div>
      </div>
    </div>
  )
}
