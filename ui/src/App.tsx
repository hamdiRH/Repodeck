import { useCallback, useEffect, useMemo, useState } from 'react'
import { TitleBar } from './components/TitleBar'
import { Sidebar } from './components/Sidebar'
import { Page } from './components/Page'
import { AccountsPage } from './components/AccountsPage'
import { ProjectsPage } from './components/ProjectsPage'
import { WorkspacePage } from './components/WorkspacePage'
import { DashboardPage } from './components/DashboardPage'
import { NAV, pageFromHash, type PageId } from './nav'
import { activeAccount, loadSide, saveSide, toggleSide, type SideState } from './sidebar'
import { pathFromHash } from './workspace'
import { applyTheme, loadTheme, saveTheme, type Theme } from './theme'
import { useEngine } from './useEngine'
import { useAppState } from './useAppState'
import { useUpdate } from './useUpdate'
import { AvatarSource } from './components/Avatar'

export function App() {
  const [theme, setTheme] = useState<Theme>(loadTheme)
  const [side, setSide] = useState<SideState>(loadSide)
  const [hash, setHash] = useState(() => window.location.hash)
  const page = pageFromHash(hash)
  const { status, buildId } = useEngine()
  const data = useAppState(status)
  const { state: update, apply: applyUpdate } = useUpdate(status)

  useEffect(() => { applyTheme(theme) }, [theme])
  useEffect(() => {
    const onHash = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const navigate = useCallback((id: PageId) => { window.location.hash = `/${id}` }, [])
  const toggleSide2 = useCallback(() => {
    setSide((s) => {
      const next = toggleSide(s)
      saveSide(next)
      return next
    })
  }, [])
  const toggleTheme = useCallback(() => {
    setTheme((t) => {
      const next: Theme = t === 'dark' ? 'light' : 'dark'
      saveTheme(next)
      return next
    })
  }, [])

  const account = activeAccount(data.state, page === 'workspace' ? pathFromHash(hash) : '')
  const item = NAV.find((n) => n.id === page) ?? NAV[0]!
  const engine = status.kind === 'connected' ? status.engine : null
  const avatarSource = useMemo(() => (engine ? (u: string) => engine.avatarUrl(u) : null), [engine])
  return (
    <AvatarSource.Provider value={avatarSource}>
    <div className="app">
      <TitleBar buildId={buildId} />
      <div className="body">
        <Sidebar side={side} onToggleSide={toggleSide2} page={page} onNavigate={navigate} theme={theme} onToggleTheme={toggleTheme} engine={status} account={account} update={update} onUpdate={applyUpdate} />
        <main className="main" data-page={page} data-testid="main" data-accounts={data.state ? data.state.accounts.length : undefined} data-projects={data.state ? data.state.projects.length : undefined}>{item.id === 'dashboard' ? <DashboardPage item={item} connected={status.kind === 'connected'} state={data.state} ask={data.ask} update={update} /> : item.id === 'projects' ? <ProjectsPage item={item} connected={status.kind === 'connected'} state={data.state} ask={data.ask} refresh={data.refresh} hash={hash} /> : item.id === 'workspace' ? <WorkspacePage item={item} connected={status.kind === 'connected'} state={data.state} ask={data.ask} hash={hash} /> : item.id === 'accounts' ? <AccountsPage item={item} connected={status.kind === 'connected'} state={data.state} error={data.error} ask={data.ask} refresh={data.refresh} hash={hash} /> : <Page item={item} />}</main>
      </div>
    </div>
    </AvatarSource.Provider>
  )
}
