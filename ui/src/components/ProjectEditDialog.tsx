import { useEffect, useState } from 'react'
import type { AppState, Project } from '../api/state'
import { t } from '../i18n'
import { parseTagInput } from '../projects'

type Props = { project: Project; state: AppState; save: (tags: string[], collectionIds: string[], newCollection: string) => Promise<void>; onClose: () => void }

/** Tags and collections of one project. Only Repodeck's own settings change; the project is not touched. */
export function ProjectEditDialog({ project, state, save, onClose }: Props) {
  const [tagText, setTagText] = useState((state.tags[project.path] ?? []).join(', '))
  const [picked, setPicked] = useState<string[]>(state.collections.filter((c) => c.paths.includes(project.path)).map((c) => c.id))
  const [fresh, setFresh] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const parsed = parseTagInput(tagText)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, busy])

  const go = async () => {
    setBusy(true)
    setError('')
    try { await save(parsed.tags, picked, fresh); onClose() } catch (e) { setError(e instanceof Error ? e.message : String(e)); setBusy(false) }
  }
  return (
    <div className="modal-backdrop">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="edit-title" data-testid="edit-dialog">
        <div className="modal-head"><h2 id="edit-title">{t('edit.title')}</h2><span className="muted mono">{project.name}</span></div>
        <div className="modal-body">
          <label className="field">
            <span>{t('edit.tags.label')}</span>
            <input data-testid="edit-tags" autoFocus value={tagText} autoComplete="off" onChange={(e: { target: { value: string } }) => setTagText(e.target.value)} aria-invalid={parsed.error !== ''} />
            <small className={parsed.error ? 'bad' : 'muted'} data-testid="edit-tags-hint">{parsed.error === 'tooMany' ? t('edit.tags.tooMany') : parsed.error === 'tooLong' ? t('edit.tags.tooLong') : t('edit.tags.hint')}</small>
          </label>
          <fieldset className="methods">
            <legend>{t('edit.collections')}</legend>
            {state.collections.length === 0 && <small className="muted" data-testid="edit-no-collections">{t('edit.collections.none')}</small>}
            {state.collections.map((c) => (
              <label key={c.id} className="check">
                <input type="checkbox" data-testid="edit-collection" checked={picked.includes(c.id)} onChange={(e: { target: { checked: boolean } }) => setPicked(e.target.checked ? [...picked, c.id] : picked.filter((x) => x !== c.id))} />
                <span>{c.name}</span>
              </label>
            ))}
          </fieldset>
          <label className="field">
            <span>{t('edit.collections.new')}</span>
            <input data-testid="edit-new-collection" value={fresh} autoComplete="off" onChange={(e: { target: { value: string } }) => setFresh(e.target.value)} />
            <small className="muted">{t('edit.collections.new.hint')}</small>
          </label>
          {error && <p className="bad" role="alert" data-testid="edit-error">{t('projects.error', { reason: error })}</p>}
        </div>
        <div className="modal-foot">
          <span className="spacer" />
          <button type="button" className="btn" data-testid="edit-cancel" disabled={busy} onClick={onClose}>{t('edit.cancel')}</button>
          <button type="button" className="btn-primary" data-testid="edit-save" disabled={busy || parsed.error !== ''} onClick={() => void go()}>{t('edit.save')}</button>
        </div>
      </div>
    </div>
  )
}
