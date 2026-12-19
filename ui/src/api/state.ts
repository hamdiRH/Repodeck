import type { Engine } from './engine'

/** A GitHub account profile, as the engine stores it. Tokens are never part of it (they stay in Windows). */
export type Account = { id: string; label: string; username: string; name: string; email: string; sshKey: string; color: string }
export type Rule = { id: string; type: 'folder' | 'owner'; value: string; account: string }
export type Project = { path: string; name: string; github: string; ssh: boolean; account: string; warnings: string[]; missing: boolean }

export type Collection = { id: string; name: string; paths: string[] }

export type AppState = {
  accounts: Account[]
  rules: Rule[]
  projects: Project[]
  folders: string[]
  favorites: string[]
  /** When each project was last opened in the Workspace, in seconds since 1970. */
  opened: Record<string, number>
  /** The user's own tags, by project path. */
  tags: Record<string, string[]>
  collections: Collection[]
  defaultAccount: string
  warning: string
  theme: string
  view: string
  lang: string
  tab: string
  cloneDir: string
  scanDepth: number
  autostart: boolean
  /** False only when the engine says the first-run steps are not finished. An older engine sends nothing, which counts as done. */
  welcome: boolean
  /** Closing the window keeps Repodeck running in the tray. */
  trayKeep: boolean
  /** The tray icon is showing. */
  tray: boolean
  terminal: string
  /** Which editor the Open in editor button starts: code, cursor or custom. */
  editor: string
  editorPath: string
  /** False when no Git program can be started: the window then shows the card "Git was not found". */
  gitFound: boolean
  gitExe: string
  /** The window checks for updates by itself once a day. */
  updateAuto: boolean
  cmderPath: string
  version: string
  buildId: string
  channel: string
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const objs = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : [])

const tagMap = (v: unknown): Record<string, string[]> =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, t]) => [k, strs(t)])) : {}

const timeMap = (v: unknown): Record<string, number> =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as Record<string, unknown>).filter((e): e is [string, number] => typeof e[1] === 'number' && e[1] > 0)) : {}

/** Turns the engine's answer into a state the screens can trust: every list is a list, every text is a string. */
export function parseState(raw: unknown): AppState {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    accounts: objs(r.profiles).map((p) => ({ id: str(p.id), label: str(p.label), username: str(p.username), name: str(p.name), email: str(p.email), sshKey: str(p.sshKey), color: str(p.color) })),
    rules: objs(r.rules).map((x) => ({ id: str(x.id), type: x.type === 'owner' ? 'owner' : 'folder', value: str(x.value), account: str(x.account) })),
    projects: objs(r.repos).map((p) => ({ path: str(p.path), name: str(p.name), github: str(p.github), ssh: p.ssh === true, account: str(p.account), warnings: strs(p.warnings), missing: p.missing === true })),
    folders: strs(r.folders),
    favorites: strs(r.favorites),
    opened: timeMap(r.opened),
    tags: tagMap(r.tags),
    collections: objs(r.collections).map((c) => ({ id: str(c.id), name: str(c.name), paths: strs(c.paths) })),
    defaultAccount: str(r.default), // the engine sends the id of the default account, or ''
    warning: str(r.warning),
    theme: str(r.theme),
    view: str(r.view),
    lang: str(r.lang),
    tab: str(r.tab),
    cloneDir: str(r.cloneDir),
    scanDepth: typeof r.scanDepth === 'number' && r.scanDepth > 0 ? Math.floor(r.scanDepth) : 5,
    autostart: r.autostart === true,
    welcome: r.welcome !== false,
    trayKeep: r.trayKeep !== false,
    tray: r.tray === true,
    terminal: str(r.terminal),
    editor: ['cursor', 'custom'].includes(str(r.editor)) ? str(r.editor) : 'code',
    editorPath: str(r.editorPath),
    gitFound: r.gitFound !== false,
    gitExe: str(r.gitExe),
    updateAuto: r.updateAuto !== false,
    cmderPath: str(r.cmderPath),
    version: str(r.version),
    buildId: str(r.buildId),
    channel: str(r.channel),
  }
}

export type Snapshot = { state: AppState | null; busy: boolean; error: string; message: string }

/**
 * The one place screens read and change engine data. Every engine action answers with the full state,
 * so after `run` the screens simply show the new state. A failed action leaves the old state in place.
 */
export class AppStore {
  private snap: Snapshot = { state: null, busy: false, error: '', message: '' }
  private subs = new Set<() => void>()
  constructor(private readonly engine: Pick<Engine, 'call'>) {}

  get(): Snapshot {
    return this.snap
  }
  subscribe(fn: () => void): () => void {
    this.subs.add(fn)
    return () => { this.subs.delete(fn) }
  }
  private set(p: Partial<Snapshot>): void {
    this.snap = { ...this.snap, ...p }
    this.subs.forEach((f) => f())
  }

  /** Asks the engine something that must not change the data on screen (the sign-in steps of the Add account dialog). Throws on failure. */
  ask(action: string, body: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    return this.engine.call(action, body)
  }

  refresh(): Promise<void> {
    return this.run('state').then(() => undefined)
  }

  /** Runs an engine action. Resolves to the engine's answer, or null when it failed (the error is in the snapshot). */
  async run(action: string, body: Record<string, unknown> = {}): Promise<Record<string, unknown> | null> {
    this.set({ busy: true, error: '' })
    try {
      const res = await this.engine.call(action, body)
      // Only a full state answer replaces the data. Sign-in actions answer with a message alone.
      this.set({ ...('profiles' in res ? { state: parseState(res) } : {}), busy: false, message: str(res.message) })
      return res
    } catch (e) {
      this.set({ busy: false, error: e instanceof Error ? e.message : String(e) })
      return null
    }
  }
}
