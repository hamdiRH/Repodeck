import { useEffect, useMemo, useRef, useState } from 'react'
import type { AppState } from '../api/state'
import { accountName, filterRepos, isAbsolute, isPicked, parseRepoInput, parseRepoList, repoPill, suggestAccount, type RemoteRepo } from '../clone'
import { ago } from '../workspace'
import { startFolder } from '../browse'
import { t, tn } from '../i18n'
import { BrowseButton } from './BrowseDialog'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
type Props = { state: AppState; ask: Ask; onCloned: () => void; onClose: () => void }
type Phase = { kind: 'idle' } | { kind: 'running' } | { kind: 'done'; message: string } | { kind: 'failed'; reason: string }
type Lookup = { kind: 'none' } | { kind: 'loading' } | { kind: 'ready'; repos: RemoteRepo[] } | { kind: 'failed'; reason: string }

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e))
const SHOWN = 8

/** Clone a repository with a chosen account. The account is suggested from the owner and can be changed. */
export function CloneDialog({ state, ask, onCloned, onClose }: Props) {
  const [url, setUrl] = useState('')
  const [account, setAccount] = useState(state.defaultAccount || state.accounts[0]?.id || '')
  const [touched, setTouched] = useState(false)
  const [protocol, setProtocol] = useState('auto')
  const [dest, setDest] = useState(state.cloneDir)
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })
  const [lookup, setLookup] = useState<Lookup>({ kind: 'none' })
  const [filter, setFilter] = useState('')
  const alive = useRef(true)
  const running = phase.kind === 'running'

  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !running) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, running])

  const ref = useMemo(() => parseRepoInput(url), [url])
  const suggestion = useMemo(() => (ref ? suggestAccount(state, ref.owner) : null), [ref, state])
  // follow the suggestion until the user picks an account themselves
  useEffect(() => { if (suggestion && !touched && suggestion.id) setAccount(suggestion.id) }, [suggestion, touched])

  // the list of the chosen account loads when the window opens and again when another account is chosen; an old answer never replaces a newer one
  const asked = useRef(0)
  const load = async () => {
    const mine = ++asked.current
    setLookup({ kind: 'loading' })
    try {
      const r = parseRepoList(await ask('repo-list', { id: account }))
      if (alive.current && mine === asked.current) setLookup({ kind: 'ready', repos: r })
    } catch (e) {
      if (alive.current && mine === asked.current) setLookup({ kind: 'failed', reason: reason(e) })
    }
  }
  useEffect(() => { if (account !== '') void load() }, [account])
  const start = async () => {
    setPhase({ kind: 'running' })
    try {
      const res = await ask('clone', { id: account, url, dest, protocol })
      if (!alive.current) return
      setPhase({ kind: 'done', message: typeof res.message === 'string' ? res.message : '' })
      onCloned()
    } catch (e) {
      if (alive.current) setPhase({ kind: 'failed', reason: reason(e) })
    }
  }

  const repos = lookup.kind === 'ready' ? filterRepos(lookup.repos, filter) : []
  const destOk = isAbsolute(dest)
  const ready = ref !== null && account !== '' && destOk && !running && phase.kind !== 'done'
  const why = suggestion && !touched && suggestion.reason !== 'none' ? t(`clone.why.${suggestion.reason}`, { owner: ref?.owner ?? '' }) : ''

  return (
    <div className="modal-backdrop">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="clone-title" data-testid="clone-dialog">
        <div className="modal-head"><h2 id="clone-title">{t('clone.title')}</h2></div>
        <div className="modal-body">
          {state.accounts.length === 0 && <p className="bad" data-testid="clone-noaccount">{t('clone.noAccount')}</p>}
          <label className="field">
            <span>{t('clone.repo')}</span>
            <input data-testid="clone-url" value={url} disabled={running} autoComplete="off" spellCheck={false} aria-invalid={url.trim() !== '' && !ref}
              onChange={(e: { target: { value: string } }) => { setUrl(e.target.value); setPhase({ kind: 'idle' }) }} />
            <small className={url.trim() !== '' && !ref ? 'bad' : 'muted'} data-testid="clone-url-hint">{url.trim() !== '' && !ref ? t('clone.repo.bad') : t('clone.repo.hint')}</small>
          </label>

          <div className="clone-or"><span>{t('clone.list.or')}</span><button type="button" className="btn ghost small" data-testid="clone-load" disabled={running || account === '' || lookup.kind === 'loading'} onClick={() => void load()}>{lookup.kind === 'loading' ? t('clone.list.loading') : t('clone.list.refresh')}</button></div>
          {lookup.kind === 'failed' && <small className="bad" role="alert" data-testid="clone-list-error">{t('clone.list.failed', { reason: lookup.reason })}</small>}
          {lookup.kind === 'ready' && (
            <div className="clone-cards">
              <div className="field"><input type="search" data-testid="clone-filter" aria-label={t('clone.list.filter')} placeholder={t('clone.list.filter')} value={filter} autoComplete="off" onChange={(e: { target: { value: string } }) => setFilter(e.target.value)} /></div>
              {repos.length === 0 && <small className="muted" data-testid="clone-list-empty">{t('clone.list.empty')}</small>}
              <ul className="clone-list" data-testid="clone-list">
                {repos.slice(0, SHOWN).map((r) => {
                  const pill = repoPill(r, state)
                  const a = r.updated ? ago(r.updated, Date.now()) : null
                  const when = a === null ? r.description : a.key === 'now' ? t('ws.ago.now') : a.key === 'date' ? r.updated.slice(0, 10) : tn(`ws.ago.${a.key}`, a.n)
                  return (
                    <li key={r.name}>
                      <button type="button" className={isPicked(r, url) ? 'clone-card on' : 'clone-card'} data-testid="clone-repo" data-pill={pill} aria-pressed={isPicked(r, url)} disabled={running} title={r.description} aria-label={t('clone.list.pick.aria', { name: r.name })}
                        onClick={() => { setUrl(r.name); setPhase({ kind: 'idle' }) }}>
                        <span className="clone-card-t"><b>{r.name}</b><span className="muted small">{pill === 'disk' ? t('clone.list.cloned') : t('clone.list.updated', { when })}</span></span>
                        <span className={`pill small ${pill === 'disk' ? 'ok' : pill === 'private' ? 'warn' : 'info'}`}>{t(`clone.pill.${pill}`)}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
              {repos.length > SHOWN && <small className="muted">{t('clone.list.more', { n: repos.length - SHOWN })}</small>}
            </div>
          )}

          <label className="field">
            <span>{t('clone.account')}</span>
            <select data-testid="clone-account" value={account} disabled={running} onChange={(e: { target: { value: string } }) => { setAccount(e.target.value); setTouched(true) }}>
              {state.accounts.map((a) => <option key={a.id} value={a.id}>{`${accountName(a)} (${a.username})`}</option>)}
            </select>
            <small className="clone-note" data-testid="clone-account-why"><i className="dot" style={{ background: state.accounts.find((a) => a.id === account)?.color || 'var(--primary)' }} aria-hidden="true" />{why || t('clone.account.hint')}</small>
          </label>
          <label className="field">
            <span>{t('clone.protocol')}</span>
            <select data-testid="clone-protocol" value={protocol} disabled={running} onChange={(e: { target: { value: string } }) => setProtocol(e.target.value)}>
              <option value="auto">{t('clone.protocol.auto')}</option>
              <option value="https">{t('clone.protocol.https')}</option>
              <option value="ssh">{t('clone.protocol.ssh')}</option>
            </select>
          </label>
          <label className="field">
            <span>{t('clone.dest')}</span>
            <div className="row">
              <input className="grow" data-testid="clone-dest" value={dest} disabled={running} autoComplete="off" spellCheck={false} aria-invalid={dest.trim() !== '' && !destOk} onChange={(e: { target: { value: string } }) => setDest(e.target.value)} />
              <BrowseButton mode="folder" start={startFolder(dest, 'folder')} ask={ask} disabled={running} testid="clone-browse" label={t('clone.dest.browse.aria')} onPick={setDest} />
            </div>
            <small className={dest.trim() !== '' && !destOk ? 'bad' : 'muted'} data-testid="clone-dest-hint">{dest.trim() !== '' && !destOk ? t('clone.dest.bad') : t('clone.dest.hint')}</small>
          </label>

          {running && <div className="card" role="status" data-testid="clone-running">{t('clone.running')}</div>}
          {phase.kind === 'failed' && <p className="bad" role="alert" data-testid="clone-error">{t('clone.failed', { reason: phase.reason })}</p>}
          {phase.kind === 'done' && <div className="card" role="status" data-testid="clone-done"><strong>{phase.message || t('clone.done')}</strong></div>}
        </div>
        <div className="modal-foot">
          <span className="spacer" />
          <button type="button" className="btn" data-testid="clone-close" disabled={running} onClick={onClose}>{t('clone.close')}</button>
          <button type="button" className="btn-primary" data-testid="clone-start" disabled={!ready} onClick={() => void start()}>{t('clone.start')}</button>
        </div>
      </div>
    </div>
  )
}
