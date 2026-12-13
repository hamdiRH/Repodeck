import { useCallback, useEffect, useRef, useState } from 'react'
import type { NavItem } from '../nav'
import type { AppState } from '../api/state'
import type { UpdateState } from '../api/update'
import { EmptyState } from './EmptyState'
import { t, tn } from '../i18n'
import { useGitStatus } from '../useGitStatus'
import { useHealth } from '../useHealth'
import { parseConnections, type Connections } from '../health'
import { statusOf } from '../projects'
import { personColor, initialOf, loginFromEmail } from '../graph'
import { workspaceHash } from '../workspace'
import { QUICK, accountsAttention, agoAt, healthRows, parseDashInfo, projectsToShow, statsOf, toneOf, warningsIn, type DashInfo, type QuickAction } from '../dashboard'
import { Avatar } from './Avatar'
import { Ico } from './Ico'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
type Props = { item: NavItem; connected: boolean; state: AppState | null; ask: Ask; update: UpdateState }
type Fetched = { total: number; toPull: number; bad: { name: string; text: string }[] } | { failed: string }

const EMPTY: DashInfo = { tools: [], recent: [] }

/** The Dashboard (board: Dashboard). What needs you, what happened lately, and whether the tools Repodeck uses are healthy. */
export function DashboardPage({ item, connected, state, ask, update }: Props) {
  const status = useGitStatus(state ? state.projects.map((p) => p.path) : null, ask)
  const { entries } = useHealth(state ? state.accounts : null, ask)
  const [info, setInfo] = useState<DashInfo>(EMPTY)
  const [infoReady, setInfoReady] = useState(false)
  const [conn, setConn] = useState<Connections | null>(null)
  const [fetching, setFetching] = useState(false)
  const [fetched, setFetched] = useState<Fetched | null>(null)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const askRef = useRef(ask)
  askRef.current = ask

  const key = state ? state.projects.map((p) => p.path).join('\n') : ''
  const load = useCallback(async () => {
    try {
      const raw = await askRef.current('dashboard-info')
      if (alive.current) setInfo(parseDashInfo(raw))
    } catch { /* an older engine has no such action: the cards say they could not look */ }
    if (alive.current) setInfoReady(true)
    try {
      const c = parseConnections(await askRef.current('status'))
      if (alive.current) setConn(c)
    } catch { /* the health row then shows only the helper */ }
  }, [])
  useEffect(() => { if (connected && state) void load() }, [connected, key, !!state])

  const fetchAll = async () => {
    setFetching(true)
    setFetched(null)
    try {
      const res = await ask('all-sync', { app: 'fetch' })
      const rows = Array.isArray(res.rows) ? (res.rows as Record<string, unknown>[]) : []
      setFetched({
        total: rows.length,
        toPull: rows.filter((r) => typeof r.text === 'string' && r.bad !== true && /to pull$/.test(r.text)).length,
        bad: rows.filter((r) => r.bad === true).map((r) => ({ name: String(r.name ?? ''), text: String(r.text ?? '') })),
      })
      void status.refresh()
      void load()
    } catch (e) {
      setFetched({ failed: e instanceof Error ? e.message : String(e) })
    } finally {
      setFetching(false)
    }
  }
  const quick = (id: QuickAction) => {
    if (id === 'fetch') { void fetchAll(); return }
    window.location.hash = id === 'clone' ? '/projects?do=clone' : id === 'scan' ? '/projects?do=scan' : '/accounts?do=add'
  }

  const now = Date.now()
  const stats = state ? statsOf(state, status.git) : null
  const levels = state ? state.accounts.map((a) => { const e = entries[a.id]; return e && e.phase === 'done' ? e.health.level : 'unknown' as const }) : []
  const checkingAccounts = state ? state.accounts.some((a) => entries[a.id]?.phase !== 'done') : false
  const accountsBad = accountsAttention(levels)
  const rows = state ? healthRows(info.tools, conn, state, update, infoReady) : []
  const warnings = warningsIn(rows)
  const me = state ? state.accounts.find((a) => a.id === state.defaultAccount) ?? state.accounts[0] : undefined
  const shown = state ? projectsToShow(state, status.git, 4) : []

  return (
    <section className="page dash" aria-labelledby="page-title" data-testid="dash">
      <div className="page-head">
        <div className="tile" aria-hidden="true"><Ico name="home" /></div>
        <div>
          <h1 id="page-title" className="sr-only">{t(item.label)}</h1>
          <p className="dash-title" data-testid="dash-title">{me ? t('dash.welcome', { name: me.username }) : t('dash.welcome.none')}</p>
          <p>{t('dash.blurb')}</p>
        </div>
      </div>
      {!connected && <div className="card" data-testid="dash-offline"><p className="muted">{t('dash.offline')}</p></div>}

      {state && stats && (
        <div className="dash-stats" data-testid="dash-stats">
          <div className="card dash-stat" data-testid="stat-accounts">
            <div className="dash-num" data-testid="stat-accounts-n">{stats.accounts}</div>
            <div>{t('dash.s.accounts')}</div>
            <div className={checkingAccounts && accountsBad === 0 ? 'info' : accountsBad > 0 ? 'warn' : 'ok'} data-testid="stat-accounts-d">
              {stats.accounts === 0 ? t('dash.s.noaccounts') : accountsBad > 0 ? tn('health.attention', accountsBad) : checkingAccounts ? t('dash.s.checking') : t('dash.s.connected')}
            </div>
          </div>
          <div className="card dash-stat" data-testid="stat-projects">
            <div className="dash-num" data-testid="stat-projects-n">{stats.projects}</div>
            <div>{t('dash.s.projects')}</div>
            <div className={stats.missing > 0 ? 'warn' : 'ok'} data-testid="stat-projects-d">{stats.missing > 0 ? tn('dash.s.missing', stats.missing) : t('dash.s.ongithub', { n: stats.onGithub })}</div>
          </div>
          <div className="card dash-stat" data-testid="stat-sync">
            <div className="dash-num" data-testid="stat-sync-n">{stats.toPull + stats.toPush}</div>
            <div>{t('dash.s.sync')}</div>
            <div className="info" data-testid="stat-sync-d">{status.loading && !stats.checked ? t('dash.s.checking') : t('dash.s.sync.detail', { pull: stats.toPull, push: stats.toPush })}</div>
          </div>
          <div className={`card dash-stat${stats.attention > 0 ? ' attn' : ''}`} data-testid="stat-attention">
            <div className="dash-num" data-testid="stat-attention-n">{stats.attention}</div>
            <div>{t('dash.s.attention')}</div>
            <div className={stats.attention > 0 ? 'warn' : 'ok'} data-testid="stat-attention-d">{stats.attention > 0 ? t('dash.s.attention.detail') : t('dash.s.allgood')}</div>
          </div>
        </div>
      )}

      {state && stats && stats.accounts > 0 && stats.projects > 0 && stats.checked && stats.attention === 0 && accountsBad === 0 && !checkingAccounts && (
        <EmptyState icon="check" tone="ok" testid="dash-clear" title={t('dash.clear.title')} body={t('dash.clear.body')}>
          <button type="button" className="btn" data-testid="dash-clear-sync" disabled={fetching} onClick={() => void fetchAll()}>{t('dash.clear.again')}</button>
        </EmptyState>
      )}

      {fetched && (
        <div className={`card dash-fetched${'failed' in fetched || fetched.bad.length > 0 ? ' bad' : ''}`} role="status" data-testid="dash-fetched">
          {'failed' in fetched
            ? <p>{t('dash.fetch.failed', { reason: fetched.failed })}</p>
            : (
              <>
                <p>{t('dash.fetch.done', { n: fetched.total, pull: fetched.toPull })}</p>
                {fetched.bad.length > 0 && (
                  <ul className="plain" data-testid="dash-fetch-bad">
                    {fetched.bad.map((b) => <li key={b.name}><strong>{b.name}</strong>{` ${b.text}`}</li>)}
                  </ul>
                )}
              </>
            )}
          <button type="button" className="btn sm" data-testid="dash-fetched-close" onClick={() => setFetched(null)}>{t('dash.fetch.close')}</button>
        </div>
      )}

      {state && (
        <div className="dash-grid">
          <div className="card dash-card" data-testid="dash-activity">
            <div className="dash-card-head"><h2>{t('dash.activity')}</h2></div>
            {info.recent.length === 0
              ? <p className="muted" data-testid="dash-activity-none">{infoReady ? t('dash.activity.none') : t('dash.s.checking')}</p>
              : (
                <ul className="dash-list">
                  {info.recent.map((r) => {
                    const when = agoAt(r.at, now)
                    const login = loginFromEmail(r.email)
                    return (
                      <li key={`${r.path}:${r.hash}`} className="dash-row" data-testid="dash-activity-row">
                        <Avatar username={login} color={personColor(r.email || r.author)} initial={initialOf(r.author)} />
                        <div className="grow dash-text">
                          <a href={workspaceHash(r.path)} className="dash-link">{t('dash.activity.item', { author: r.author, project: r.name })}</a>
                          <div className="muted small ellipsis">{r.subject}</div>
                        </div>
                        <span className="muted small" data-testid="dash-activity-when">{when.key === 'date' ? new Date(r.at * 1000).toLocaleDateString() : when.key === 'now' ? t('ws.ago.now') : tn(`ws.ago.${when.key}`, when.n)}</span>
                      </li>
                    )
                  })}
                </ul>
              )}
          </div>

          <div className="card dash-card" data-testid="dash-projects">
            <div className="dash-card-head"><h2>{t('dash.projects')}</h2><a href="#/projects" className="dash-all" data-testid="dash-projects-all">{t('dash.viewall')}</a></div>
            {shown.length === 0
              ? <p className="muted" data-testid="dash-projects-none">{t('dash.projects.none')}</p>
              : (
                <ul className="dash-list">
                  {shown.map((p) => {
                    const g = status.git[p.path]
                    const k = statusOf(p, g)
                    const acct = state.accounts.find((a) => a.id === (p.account || state.defaultAccount))
                    return (
                      <li key={p.path} className="dash-row" data-testid="dash-project">
                        <span className="tile sm" aria-hidden="true" style={{ background: acct?.color || undefined }}>{initialOf(p.name)}</span>
                        <div className="grow dash-text">
                          <a href={workspaceHash(p.path)} className="dash-link" data-testid="dash-project-open"><strong>{p.name}</strong></a>
                          <div className="muted mono small ellipsis">{p.path}</div>
                        </div>
                        <span className={`pill ${toneOf(k)}`} data-testid="dash-project-status" data-kind={k}>{k === 'changed' ? t('status.changed', { n: g?.changed ?? 0 }) : k === 'behind' ? t('status.behind', { n: g?.behind ?? 0 }) : k === 'ahead' ? t('status.ahead', { n: g?.ahead ?? 0 }) : t(`status.${k}`)}</span>
                      </li>
                    )
                  })}
                </ul>
              )}
          </div>

          <div className="card dash-card" data-testid="dash-health">
            <div className="dash-card-head">
              <h2>{t('dash.health')}</h2>
              {infoReady && <span className={`pill ${warnings > 0 ? 'warn' : 'ok'}`} data-testid="dash-health-count">{warnings > 0 ? tn('dash.health.warnings', warnings) : t('dash.health.allgood')}</span>}
            </div>
            <ul className="dash-list">
              {rows.map((r) => (
                <li key={r.id} className="dash-row" data-testid="dash-health-row" data-id={r.id}>
                  <div className="grow">
                    <div>{t(r.name)}</div>
                    {r.value && <div className="muted mono small" data-testid="dash-health-value">{'raw' in r.value ? r.value.raw : t(r.value.key, r.value.params)}</div>}
                  </div>
                  <span className={`pill ${r.tone}`} data-testid="dash-health-pill" data-tone={r.tone}>{t(r.pill)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <div className="dash-quick" data-testid="dash-quick">
        {QUICK.map((q) => (
          <button key={q.id} type="button" className="card dash-q" data-testid={`quick-${q.id}`} disabled={!state || !connected || (q.id === 'fetch' && (fetching || state.projects.length === 0))} onClick={() => quick(q.id)}>
            <span className="tile sm quiet" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={q.icon} /></svg></span>
            <span><strong>{q.id === 'fetch' && fetching ? t('dash.q.fetching') : t(`dash.q.${q.id}`)}</strong><span className="muted small dash-q-d">{t(`dash.q.${q.id}.d`)}</span></span>
          </button>
        ))}
      </div>
    </section>
  )
}
