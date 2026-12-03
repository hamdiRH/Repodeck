import { useState } from 'react'
import type { NavItem } from '../nav'
import { parseState, type AppState } from '../api/state'
import { accountViews, type AccountView } from '../accounts'
import { saveBody, type Draft } from '../addAccount'
import { t, tn } from '../i18n'
import { PageHead } from './Page'
import { AddAccountDialog } from './AddAccountDialog'
import { RemoveAccountDialog } from './RemoveAccountDialog'

type Props = { item: NavItem; connected: boolean; state: AppState | null; error: string; ask: (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>; refresh: () => Promise<void> }

/** The Accounts screen: the list of accounts, or the empty state, and the Add account dialog. */
export function AccountsPage({ item, connected, state, error, ask, refresh }: Props) {
  const [adding, setAdding] = useState(false)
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
  return (
    <section className="page" aria-labelledby="page-title">
      <PageHead item={item}>
        {state && views.length > 0 && <span className="muted" data-testid="accounts-count">{tn('accounts.count', views.length)}</span>}
        <button type="button" className="btn-primary" data-testid="add-account" disabled={!state} onClick={() => setAdding(true)}>{t('accounts.add')}</button>
      </PageHead>
      {!connected && <div className="card" data-testid="accounts-offline"><p className="muted">{t('accounts.offline')}</p></div>}
      {connected && !state && !error && <div className="card" data-testid="accounts-loading"><p className="muted">{t('accounts.loading')}</p></div>}
      {connected && !state && error && <div className="card" role="alert" data-testid="accounts-error"><p>{t('accounts.error', { reason: error })}</p></div>}
      {state && views.length === 0 && (
        <div className="card empty" data-testid="accounts-empty">
          <h2>{t('accounts.empty.title')}</h2>
          <p className="muted">{t('accounts.empty.body')}</p>
        </div>
      )}
      {state && views.length > 0 && (
        <ul className="account-list" aria-label={t('accounts.list')} data-testid="accounts-list">
          {views.map((v) => (
            <li key={v.id} className="card account" data-testid="account-row" data-account={v.id} data-default={v.isDefault}>
              <span className="avatar" aria-hidden="true" style={v.color ? { background: v.color } : undefined}>{v.initial}</span>
              <div className="account-main">
                <div className="account-title">
                  <strong>{v.label}</strong>
                  {v.isDefault && <span className="pill ok" data-testid="default-badge">{t('accounts.default')}</span>}
                </div>
                <span className="muted mono">@{v.username}</span>
                <span className="muted">{v.name && v.email ? t('accounts.identity', { name: v.name, email: v.email }) : t('accounts.noIdentity')}</span>
              </div>
              <span className="spacer" />
              <span className="muted" data-testid="account-ssh">{v.hasSsh ? t('accounts.ssh') : t('accounts.noSsh')}</span>
              <span className="chip" data-testid="account-projects">{tn('accounts.projects', v.projects)}</span>
              <button type="button" className="btn" data-testid="account-remove" aria-label={t('accounts.remove.aria', { label: v.label })} onClick={() => setRemoving(v)}>{t('accounts.remove')}</button>
            </li>
          ))}
        </ul>
      )}
      {adding && state && <AddAccountDialog existing={state.accounts.map((a) => a.username)} ask={ask} save={save} onClose={() => setAdding(false)} />}
      {removing && <RemoveAccountDialog label={removing.label} remove={() => remove(removing.id)} onClose={() => setRemoving(null)} />}
    </section>
  )
}
