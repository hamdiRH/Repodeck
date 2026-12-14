import { useEffect, useState } from 'react'
import type { NavItem } from '../nav'
import { parseState, type AppState } from '../api/state'
import { accountViews, type AccountView } from '../accounts'
import { saveBody, type Draft } from '../addAccount'
import { LOGIN_TEXT, SSH_TEXT } from '../health'
import { useHealth } from '../useHealth'
import { EmptyState } from './EmptyState'
import { t, tn } from '../i18n'
import { Avatar } from './Avatar'
import { PageHead } from './Page'
import { AddAccountDialog } from './AddAccountDialog'
import { doFromHash } from '../dashboard'
import { RemoveAccountDialog } from './RemoveAccountDialog'

type Props = { item: NavItem; connected: boolean; state: AppState | null; error: string; ask: (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>; refresh: () => Promise<void>; hash?: string }

/** The Accounts screen: the list of accounts, or the empty state, and the Add account dialog. */
export function AccountsPage({ item, connected, state, error, ask, refresh, hash = '' }: Props) {
  const [adding, setAdding] = useState(false)
  // The Dashboard's Add account arrives as #/accounts?do=add: open the window once, then clear the address.
  const wanted = doFromHash(hash)
  useEffect(() => {
    if (wanted !== 'add' || !state) return
    setAdding(true)
    if (typeof history !== 'undefined') history.replaceState(null, '', '#/accounts')
  }, [wanted, !!state])
  const [removing, setRemoving] = useState<AccountView | null>(null)

  /** Saves the new account, then (if asked) makes it the default. The list is reloaded even when the second step fails. */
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
  const remove = async (id: string) => {
    try { await ask('delete', { id }) } finally { await refresh() }
  }
  const views = state ? accountViews(state) : []
  const { entries, check } = useHealth(state ? state.accounts : null, ask)
  const [note, setNote] = useState<{ text: string; undoTo: string; bad?: boolean } | null>(null)
  const [signing, setSigning] = useState('')
  const accountOf = (id: string) => state?.accounts.find((a) => a.id === id)

  /** Makes an account the default (and switches the GitHub CLI too, which the engine does when it can). Undo goes back to the previous default. */
  const makeDefault = async (id: string) => {
    const before = state?.defaultAccount ?? ''
    try {
      const res = await ask('default', { id })
      const label = accountOf(id)?.label ?? ''
      const gh = String(res.message ?? '').includes('GitHub CLI switched')
      setNote({ text: t(gh ? 'accounts.switchedGh' : 'accounts.switched', { label }), undoTo: before !== id ? before : '' })
    } catch (e) {
      setNote({ text: t('accounts.actionFailed', { reason: e instanceof Error ? e.message : String(e) }), undoTo: '', bad: true })
    } finally {
      await refresh()
    }
  }
  const signInAgain = async (id: string) => {
    setSigning(id)
    try {
      await ask('login', { id })
    } catch (e) {
      setNote({ text: t('accounts.actionFailed', { reason: e instanceof Error ? e.message : String(e) }), undoTo: '', bad: true })
    } finally {
      setSigning('')
    }
    const a = accountOf(id)
    if (a) await check([a], false)
  }
  const levels = views.map((v) => { const e = entries[v.id]; return e && e.phase === 'done' ? e.health.level : 'ok' })
  const attention = levels.filter((l) => l === 'bad' || l === 'warn').length
  return (
    <section className="page" aria-labelledby="page-title">
      <PageHead item={item}>
        {state && views.length > 0 && <span className="muted" data-testid="accounts-count">{tn('accounts.count', views.length)}</span>}
        <button type="button" className="btn-primary" data-testid="add-account" disabled={!state} onClick={() => setAdding(true)}>{t('accounts.add')}</button>
      </PageHead>
      {!connected && <div className="card" data-testid="accounts-offline"><p className="muted">{t('accounts.offline')}</p></div>}
      {connected && !state && !error && <div className="card" data-testid="accounts-loading"><p className="muted">{t('accounts.loading')}</p></div>}
      {connected && !state && error && <div className="card" role="alert" data-testid="accounts-error"><p>{t('accounts.error', { reason: error })}</p></div>}
      {note && (
        <div className={note.bad ? 'card note bad' : 'card note'} role="status" data-testid="accounts-note">
          <span>{note.text}</span>
          <span className="spacer" />
          {note.undoTo && <button type="button" className="btn" data-testid="undo-default" onClick={() => { const to = note.undoTo; setNote(null); void makeDefault(to) }}>{t('accounts.undo')}</button>}
        </div>
      )}
      {state && views.length > 0 && (
        <div className="row health-bar">
          {attention > 0 && <span className="pill warn" data-testid="attention">{tn('health.attention', attention)}</span>}
          <span className="spacer" />
          <button type="button" className="btn" data-testid="check-all" disabled={state.accounts.length === 0} onClick={() => void check(state.accounts, true)}>{t('health.checkAll')}</button>
        </div>
      )}
      {state && views.length === 0 && (
        <EmptyState icon="user" testid="accounts-empty" title={t('accounts.empty.title')} body={t('accounts.empty.body')}>
          <button type="button" className="btn-primary" data-testid="empty-add-account" onClick={() => setAdding(true)}>{t('accounts.add')}</button>
        </EmptyState>
      )}
      {state && views.length > 0 && (
        <ul className="account-list" aria-label={t('accounts.list')} data-testid="accounts-list">
          {views.map((v) => (
            <li key={v.id} className="card account" data-testid="account-row" data-account={v.id} data-default={v.isDefault}>
              <Avatar username={v.username} color={v.color} initial={v.initial} />
              <div className="account-main">
                <div className="account-title">
                  <strong>{v.label}</strong>
                  {v.isDefault && <span className="pill ok" data-testid="default-badge">{t('accounts.default')}</span>}
                </div>
                <span className="muted mono">@{v.username}</span>
                <span className="muted">{v.name && v.email ? t('accounts.identity', { name: v.name, email: v.email }) : t('accounts.noIdentity')}</span>
              </div>
              <span className="spacer" />
              <div className="account-side">
                <div className="row">
                  <span className="muted" data-testid="account-ssh">{v.hasSsh ? t('accounts.ssh') : t('accounts.noSsh')}</span>
                  <span className="chip" data-testid="account-projects">{tn('accounts.projects', v.projects)}</span>
                </div>
                <Health entry={entries[v.id]} />
                <div className="row">
                  {!v.isDefault && <button type="button" className="btn" data-testid="make-default-btn" aria-label={t('accounts.makeDefault.aria', { label: v.label })} onClick={() => void makeDefault(v.id)}>{t('accounts.makeDefault')}</button>}
                  <button type="button" className="btn" data-testid="account-check" disabled={entries[v.id]?.phase === 'checking'} onClick={() => { const a = accountOf(v.id); if (a) void check([a], true) }}>{t('health.check')}</button>
                  {(() => { const e = entries[v.id]; return e && e.phase === 'done' && (e.health.login === 'expired' || e.health.login === 'missing') ? (
                    <button type="button" className="btn" data-testid="sign-in-again" disabled={signing === v.id} onClick={() => void signInAgain(v.id)}>{signing === v.id ? t('health.checking') : t('health.signInAgain')}</button>) : null })()}
                  <button type="button" className="btn" data-testid="account-remove" aria-label={t('accounts.remove.aria', { label: v.label })} onClick={() => setRemoving(v)}>{t('accounts.remove')}</button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {adding && state && <AddAccountDialog existing={state.accounts.map((a) => a.username)} ask={ask} save={save} onClose={() => setAdding(false)} />}
      {removing && <RemoveAccountDialog label={removing.label} remove={() => remove(removing.id)} onClose={() => setRemoving(null)} />}
    </section>
  )
}

type EntryProp = ReturnType<typeof useHealth>['entries'][string] | undefined

/** One line of health chips for an account row. */
function Health({ entry }: { entry: EntryProp }) {
  if (!entry) return null
  if (entry.phase === 'checking') return <span className="muted" data-testid="health" data-level="checking">{t('health.checking')}</span>
  const h = entry.health
  const ssh = SSH_TEXT[h.ssh]
  return (
    <div className="row" data-testid="health" data-level={h.level} title={h.detail ? t('health.detail', { detail: h.detail }) : undefined}>
      <span className={`pill ${h.level === 'ok' ? 'ok' : h.level === 'bad' ? 'bad' : 'warn'}`} data-testid="health-login">{t(LOGIN_TEXT[h.login])}</span>
      {ssh && <span className={`pill ${h.ssh === 'ok' ? 'ok' : h.ssh === 'failed' ? 'bad' : 'warn'}`} data-testid="health-ssh">{t(ssh)}</span>}
    </div>
  )
}
