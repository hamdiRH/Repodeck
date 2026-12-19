import { useCallback, useEffect, useMemo, useState } from 'react'
import { TitleBar } from './components/TitleBar'
import { Sidebar } from './components/Sidebar'
import { Page } from './components/Page'
import { AccountsPage } from './components/AccountsPage'
import { ProjectsPage } from './components/ProjectsPage'
import { WorkspacePage } from './components/WorkspacePage'
import { DashboardPage } from './components/DashboardPage'
import { GitMissingCard } from './components/GitMissingCard'
import { ExtensionsPage } from './components/ExtensionsPage'
import { AboutPage } from './components/AboutPage'
import { WelcomePage } from './components/WelcomePage'
import { shouldWelcome } from './welcome'
import { keepInTray, sendKeepInTray } from './tray'
import { SettingsPage } from './components/SettingsPage'
import { NAV, pageFromHash, type PageId } from './nav'
import { activeAccount, loadSide, saveSide, toggleSide, type SideState } from './sidebar'
import { pathFromHash } from './workspace'
import { applyTheme, loadThemePref, resolveTheme, saveTheme, systemPrefersDark, type Theme, type ThemePref } from './theme'
import { useEngine } from './useEngine'
import { useAppState } from './useAppState'
import { useUpdate } from './useUpdate'
import { OfflineBanner } from './components/OfflineBanner'
import { NoticeBell } from './components/NoticeBell'
import { dirOf, localeOf, setLocale } from './i18n'
import { NoticePost, useNotices } from './useNotices'
import { AvatarSource } from './components/Avatar'

export function App() {
  const [pref, setPref] = useState<ThemePref>(loadThemePref)
  const [systemDark, setSystemDark] = useState(systemPrefersDark)
  const theme: Theme = resolveTheme(pref, systemDark)
  const [side, setSide] = useState<SideState>(loadSide)
  const [hash, setHash] = useState(() => window.location.hash)
  const page = pageFromHash(hash)
  const { status, buildId } = useEngine()
  const data = useAppState(status)
  const { state: update, apply: applyUpdate, check: checkUpdate, cancel: cancelUpdate, checkedAt } = useUpdate(status, data.state ? data.state.updateAuto : null)

  // the language follows the saved choice. It is set before the screens draw, and the screens start again when it changes
  const lang = localeOf(data.state ? data.state.lang : '')
  setLocale(lang)
  useEffect(() => { document.documentElement.lang = lang; document.documentElement.dir = dirOf(lang) }, [lang])
  const notices = useNotices(status.kind === 'connected' ? data.ask : null)
  useEffect(() => { applyTheme(theme) }, [theme])
  // decided once, when the first state arrives, so adding an account in the steps does not close them
  const [welcome, setWelcome] = useState<boolean | null>(null)
  useEffect(() => { if (welcome === null && data.state) setWelcome(shouldWelcome(data.state)) }, [data.state, welcome])
  useEffect(() => {
    // follows Windows while "System" is chosen
    let q: MediaQueryList | null = null
    try { q = window.matchMedia('(prefers-color-scheme: dark)') } catch { return }
    const on = () => setSystemDark(q!.matches)
    q.addEventListener('change', on)
    return () => q!.removeEventListener('change', on)
  }, [])
  const keep = keepInTray(data.state)
  useEffect(() => { void sendKeepInTray(keep) }, [keep])
  const choosePref = useCallback((next: ThemePref) => { saveTheme(next); setPref(next) }, [])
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
    const next: ThemePref = theme === 'dark' ? 'light' : 'dark'
    saveTheme(next)
    setPref(next)
  }, [theme])

  const account = activeAccount(data.state, page === 'workspace' ? pathFromHash(hash) : '')
  const item = NAV.find((n) => n.id === page) ?? NAV[0]!
  const engine = status.kind === 'connected' ? status.engine : null
  const avatarSource = useMemo(() => (engine ? (u: string) => engine.avatarUrl(u) : null), [engine])
  return (
    <AvatarSource.Provider value={avatarSource}>
    <NoticePost.Provider value={notices.post}>
    <div className="app" key={lang}>
      <TitleBar buildId={buildId} bell={status.kind === 'connected' ? <NoticeBell list={notices.list} onRead={(id) => void notices.read(id)} onReadAll={() => void notices.readAll()} onClear={() => void notices.clear()} onOpen={(to) => { window.location.hash = to }} /> : undefined} />
      <OfflineBanner />
      {welcome && data.state ? <WelcomePage state={data.state} ask={data.ask} refresh={data.refresh} onDone={() => { setWelcome(false); window.location.hash = '/dashboard' }} /> : <div className="body">
        <Sidebar side={side} onToggleSide={toggleSide2} page={page} onNavigate={navigate} theme={theme} onToggleTheme={toggleTheme} engine={status} account={account} update={update} onUpdate={applyUpdate} />
        <main className="main" data-page={page} data-testid="main" data-accounts={data.state ? data.state.accounts.length : undefined} data-projects={data.state ? data.state.projects.length : undefined}><GitMissingCard state={data.state} ask={data.ask} refresh={data.refresh} />{item.id === 'dashboard' ? <DashboardPage item={item} connected={status.kind === 'connected'} state={data.state} ask={data.ask} update={update} /> : item.id === 'projects' ? <ProjectsPage item={item} connected={status.kind === 'connected'} state={data.state} ask={data.ask} refresh={data.refresh} hash={hash} /> : item.id === 'workspace' ? <WorkspacePage item={item} connected={status.kind === 'connected'} state={data.state} ask={data.ask} hash={hash} /> : item.id === 'accounts' ? <AccountsPage item={item} connected={status.kind === 'connected'} state={data.state} error={data.error} ask={data.ask} refresh={data.refresh} hash={hash} /> : item.id === 'settings' ? <SettingsPage item={item} connected={status.kind === 'connected'} state={data.state} ask={data.ask} refresh={data.refresh} pref={pref} onPref={choosePref} update={update} onCheck={checkUpdate} onApply={applyUpdate} noticesPaused={notices.list.paused} onPauseNotices={(on) => void notices.pause(on)} /> : item.id === 'extensions' ? <ExtensionsPage item={item} /> : item.id === 'about' ? <AboutPage item={item} state={data.state} kind={engine?.conn.kind} update={update} onCheck={checkUpdate} onApply={applyUpdate} onCancel={cancelUpdate} checkedAt={checkedAt} /> : <Page item={item} />}</main>
      </div>}
    </div>
    </NoticePost.Provider>
    </AvatarSource.Provider>
  )
}
