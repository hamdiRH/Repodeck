import { useEffect, useState } from 'react'
import type { NavItem } from '../nav'
import { parseState, type AppState } from '../api/state'
import { accountStats, accountViews, isInactive, methodMarks, type AccountFilter, type AccountView, type Mark } from '../accounts'
import { saveBody, type Draft } from '../addAccount'
import { LOGIN_TEXT, SSH_TEXT } from '../health'
import { useHealth } from '../useHealth'
import { EmptyState } from './EmptyState'
import { t, tn } from '../i18n'
import { Avatar } from './Avatar'
import { PageHead } from './Page'
import { AccountPanel } from './AccountPanel'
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
  const [selected, setSelected] = useState('')
  const [filter, setFilter] = useState<AccountFilter>('all')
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
  const healthOf = (id: string) => { const e = entries[id]; return e && e.phase === 'done' ? e.health : null }
  const healths = Object.fromEntries(views.map((v) => [v.id, healthOf(v.id)]))
  const stats = accountStats(views, healths, state ? state.projects.length : 0)
  const inactiveN = views.filter((v) => isInactive(healths[v.id] ?? null)).length
  const shown = views.filter((v) => filter === 'all' || (filter === 'inactive') === isInactive(healths[v.id] ?? null))
  const chosen = shown.find((v) => v.id === selected) ?? shown[0] ?? null
  const chosenEntry = chosen ? entries[chosen.id] : undefined
  const chosenHealth = chosen ? healthOf(chosen.id) : null
  const defaultLabel = views.find((v) => v.isDefault)?.label ?? ''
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
        <div className="stat-cards" data-testid="account-stats">
          <div className="card stat" data-testid="stat-accounts"><strong data-testid="stat-accounts-n">{stats.accounts}</strong><span>{t('accounts.stat.accounts')}</span><span className="muted small">{defaultLabel ? t('accounts.stat.default', { label: defaultLabel }) : t('accounts.stat.noDefault')}</span></div>
          <div className={stats.attention > 0 ? 'card stat attn' : 'card stat'} data-testid="stat-connected"><strong data-testid="stat-connected-n">{t('accounts.stat.of', { n: stats.connected, total: stats.accounts })}</strong><span>{t('accounts.stat.connected')}</span><span className="muted small" data-testid="stat-connected-d">{stats.checked < stats.accounts ? t('accounts.stat.checking') : stats.attention > 0 ? tn('health.attention', stats.attention) : t('accounts.stat.allGood')}</span></div>
          <div className="card stat" data-testid="stat-ssh"><strong data-testid="stat-ssh-n">{stats.ssh}</strong><span>{t('accounts.stat.ssh')}</span><span className="muted small">{stats.ssh === 0 ? t('accounts.stat.ssh.none') : stats.withoutSsh > 0 ? tn('accounts.stat.ssh.missing', stats.withoutSsh) : t('accounts.stat.ssh.all')}</span></div>
          <div className="card stat" data-testid="stat-projects"><strong data-testid="stat-projects-n">{stats.projects}</strong><span>{t('accounts.stat.projects')}</span><span className="muted small">{t('accounts.stat.projects.d')}</span></div>
        </div>
      )}
      {state && views.length > 0 && (
        <div className="row health-bar">
          <div className="row chips" role="group" aria-label={t('accounts.chips')} data-testid="accounts-chips">
            <button type="button" className={filter === 'all' ? 'chipbtn on' : 'chipbtn'} data-testid="accounts-chip-all" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>{t('accounts.chip.all', { n: views.length })}</button>
            <button type="button" className={filter === 'active' ? 'chipbtn on' : 'chipbtn'} data-testid="accounts-chip-active" aria-pressed={filter === 'active'} onClick={() => setFilter('active')}>{t('accounts.chip.active', { n: views.length - inactiveN })}</button>
            <button type="button" className={filter === 'inactive' ? 'chipbtn on' : 'chipbtn'} data-testid="accounts-chip-inactive" aria-pressed={filter === 'inactive'} onClick={() => setFilter('inactive')}>{t('accounts.chip.inactive', { n: inactiveN })}</button>
          </div>
          <span className="spacer" />
          {attention > 0 && <span className="pill warn" data-testid="attention">{tn('health.attention', attention)}</span>}
          <button type="button" className="btn" data-testid="check-all" disabled={state.accounts.length === 0} onClick={() => void check(state.accounts, true)}>{t('health.checkAll')}</button>
        </div>
      )}
      {state && views.length === 0 && (
        <EmptyState icon="user" testid="accounts-empty" title={t('accounts.empty.title')} body={t('accounts.empty.body')}>
          <button type="button" className="btn-primary" data-testid="empty-add-account" onClick={() => setAdding(true)}>{t('accounts.add')}</button>
        </EmptyState>
      )}
      {state && views.length > 0 && (
        <div className="accounts-grid">
          <div className="plist">
            {shown.length === 0 && <div className="card" data-testid="accounts-nomatch"><p className="muted">{t('accounts.noMatch')}</p></div>}
            <ul className="account-list compact" aria-label={t('accounts.list')} data-testid="accounts-list">
              {shown.map((v) => {
                const m = methodMarks(entries[v.id]?.phase === 'done' ? healthOf(v.id) : null, v.hasSsh)
                return (
                  <li key={v.id} className="card account" data-testid="account-row" data-account={v.id} data-default={v.isDefault} data-selected={chosen?.id === v.id}>
                    <button type="button" className="account-select" data-testid="account-select" aria-pressed={chosen?.id === v.id} aria-label={t('accounts.select.aria', { label: v.label })} onClick={() => setSelected(v.id)}>
                      <Avatar username={v.username} color={v.color} initial={v.initial} />
                      <span className="account-main">
                        <span className="account-title">
                          <strong>{v.label}</strong>
                          {v.isDefault && <span className="pill ok" data-testid="default-badge">{t('accounts.default')}</span>}
                        </span>
                        <span className="muted mono">@{v.username}</span>
                        <span className="muted">{v.name && v.email ? t('accounts.identity', { name: v.name, email: v.email }) : t('accounts.noIdentity')}</span>
                      </span>
                      <span className="checklist">
                        <span className={`check ${m.https}`} data-testid="account-https" data-mark={m.https}><i aria-hidden="true">{markGlyph(m.https)}</i>{t('accounts.method.https')}</span>
                        <span className={`check ${m.gh}`} data-testid="account-gh" data-mark={m.gh}><i aria-hidden="true">{markGlyph(m.gh)}</i>{t('accounts.method.gh')}</span>
                        <span className={`check ${m.ssh}`} data-mark={m.ssh}><i aria-hidden="true">{markGlyph(m.ssh)}</i><span data-testid="account-ssh">{v.hasSsh ? t('accounts.ssh') : t('accounts.noSsh')}</span></span>
                      </span>
                      <span className="account-n"><strong data-testid="account-projects">{tn('accounts.projects', v.projects)}</strong></span>
                    </button>
                    <div className="account-side"><Health entry={entries[v.id]} /></div>
                  </li>
                )
              })}
            </ul>
            <button type="button" className="add-another" data-testid="add-another" onClick={() => setAdding(true)}>
              <strong>{t('accounts.addAnother')}</strong>
              <span className="muted small">{t('accounts.addAnother.d')}</span>
            </button>
          </div>
          {chosen && <AccountPanel v={chosen} health={chosenHealth} checking={chosenEntry?.phase === 'checking'} signing={signing === chosen.id}
            canSignIn={!!chosenHealth && (chosenHealth.login === 'expired' || chosenHealth.login === 'missing')}
            onDefault={() => void makeDefault(chosen.id)} onCheck={() => { const a = accountOf(chosen.id); if (a) void check([a], true) }} onSignIn={() => void signInAgain(chosen.id)} onRemove={() => setRemoving(chosen)} />}
        </div>
      )}
      {adding && state && <AddAccountDialog existing={state.accounts.map((a) => a.username)} ask={ask} save={save} onClose={() => setAdding(false)} onScan={() => { setAdding(false); window.location.hash = '/projects?do=scan' }} />}
      {removing && <RemoveAccountDialog label={removing.label} remove={() => remove(removing.id)} onClose={() => setRemoving(null)} />}
    </section>
  )
}

const markGlyph = (m: Mark): string => (m === 'ok' ? '✓' : m === 'bad' ? '!' : m === 'wait' ? '…' : '–')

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
