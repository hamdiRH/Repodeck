import { createContext, useContext, useEffect, useState } from 'react'
import { t } from '../i18n'
import { linksIn } from '../drawer'

/** Opens a web address with the app that the engine knows (set by the workspace). Without it a plain link is used. */
export const LinkOpener = createContext<((url: string) => void) | null>(null)

/** Short details stay in the card. Long ones (a push that GitHub refused prints a page of text) go behind a button into a window. */
export const isLong = (details: string): boolean => details.length > 300 || details.split('\n').length > 6

export function ProblemDetails({ details, title, autoOpen = false }: { details: string; title: string; autoOpen?: boolean }) {
  const [open, setOpen] = useState(autoOpen && isLong(details))
  useEffect(() => { setOpen(autoOpen && isLong(details)) }, [details, autoOpen])
  if (details === '') return null
  if (!isLong(details)) return <pre className="mono small wrap">{details}</pre>
  return (
    <>
      <button type="button" className="btn small" data-testid="problem-details-btn" onClick={() => setOpen(true)}>{t('problem.show')}</button>
      {open && <DetailsWindow details={details} title={title} onClose={() => setOpen(false)} />}
    </>
  )
}

function DetailsWindow({ details, title, onClose }: { details: string; title: string; onClose: () => void }) {
  const opener = useContext(LinkOpener)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const links = linksIn(details)
  const copy = async () => {
    try { await navigator.clipboard.writeText(details); setNote({ ok: true, text: t('problem.copied') }) } catch { setNote({ ok: false, text: t('problem.copyFailed') }) }
  }
  return (
    <div className="modal-backdrop top">
      <div className="modal problem-modal" role="dialog" aria-modal="true" aria-labelledby="problem-title" data-testid="problem-dialog" onKeyDown={(e: { key: string }) => { if (e.key === 'Escape') onClose() }}>
        <h2 id="problem-title" className="modal-title">{title || t('problem.title')}</h2>
        <small className="muted">{t('problem.lines', { n: details.split('\n').length })}</small>
        <pre className="problem-details mono small" tabIndex={0} data-testid="problem-details">{details}</pre>
        {links.length > 0 && (
          <div className="column" data-testid="problem-links" aria-label={t('problem.links')}>
            {links.map((l) => (
              <a key={l} className="mono small problem-link" href={l} target="_blank" rel="noopener noreferrer" title={t('problem.link.open', { link: l })} data-testid="problem-link"
                onClick={(e: { preventDefault: () => void }) => { if (opener) { e.preventDefault(); opener(l) } }}>{l}</a>
            ))}
          </div>
        )}
        <div className="modal-foot">
          {note && <span className={note.ok ? 'ok small' : 'bad small'} role="status" data-testid="problem-note">{note.text}</span>}
          <span className="spacer" />
          <button type="button" className="btn" data-testid="problem-copy" onClick={() => void copy()}>{t('problem.copy')}</button>
          <button type="button" className="btn-primary" data-testid="problem-close" autoFocus onClick={onClose}>{t('problem.close')}</button>
        </div>
      </div>
    </div>
  )
}
