import type { AppState, Project } from './api/state'
import type { TextKey } from './i18n'
import type { UpdateState } from './api/update'
import type { Connections, Level } from './health'
import { statusOf, type GitInfo, type StatusKind } from './projects'
import { ago } from './workspace'

export type ToolId = 'git' | 'gh' | 'ssh-agent' | 'credential-helper'
export type Tool = { id: ToolId; version: string; ok: boolean; note: string; path?: string }
export type Recent = { path: string; name: string; hash: string; author: string; email: string; subject: string; at: number }
export type DashInfo = { tools: Tool[]; recent: Recent[] }
export type Tone = 'ok' | 'warn' | 'bad' | 'info'

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const IDS: ToolId[] = ['git', 'gh', 'ssh-agent', 'credential-helper']

/** Turns the engine's answer into lists the screen can trust. An older engine without this action gives empty lists. */
export function parseDashInfo(raw: unknown): DashInfo {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : [])
  return {
    tools: list(r.tools)
      .filter((x) => IDS.includes(x.id as ToolId))
      .map((x) => ({ id: x.id as ToolId, version: str(x.version), ok: x.ok === true, note: str(x.note), path: str(x.path) })),
    recent: list(r.recent)
      .filter((x) => str(x.hash) !== '')
      .map((x) => ({ path: str(x.path), name: str(x.name), hash: str(x.hash), author: str(x.author), email: str(x.email), subject: str(x.subject), at: typeof x.at === 'number' ? x.at : 0 })),
  }
}

/** A project needs you when it has changes, is behind, cannot be read or is gone. */
export const needsYou = (k: StatusKind): boolean => k === 'changed' || k === 'behind' || k === 'error' || k === 'missing'

export type Stats = { accounts: number; projects: number; onGithub: number; missing: number; toPull: number; toPush: number; attention: number; checked: boolean }

export function statsOf(state: AppState, git: Record<string, GitInfo>): Stats {
  let toPull = 0, toPush = 0, attention = 0
  for (const p of state.projects) {
    const g = git[p.path]
    const k = statusOf(p, g)
    if (needsYou(k)) attention++
    if (g && !p.missing && !g.error) {
      if (g.behind > 0) toPull++
      if (g.ahead > 0) toPush++
    }
  }
  return {
    accounts: state.accounts.length,
    projects: state.projects.length,
    onGithub: state.projects.filter((p) => p.github !== '').length,
    missing: state.projects.filter((p) => p.missing).length,
    toPull, toPush, attention,
    checked: state.projects.length === 0 || Object.keys(git).length > 0,
  }
}

/** Projects to show on the Dashboard: favourites first, then those that need you, then the rest by name. */
export function projectsToShow(state: AppState, git: Record<string, GitInfo>, max: number): Project[] {
  const fav = new Set(state.favorites)
  const rank = (p: Project): number => (fav.has(p.path) ? 0 : needsYou(statusOf(p, git[p.path])) ? 1 : 2)
  return [...state.projects]
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
    .slice(0, max)
}

export const toneOf = (k: StatusKind): Tone => (k === 'clean' ? 'ok' : k === 'changed' || k === 'behind' ? 'warn' : k === 'missing' || k === 'error' ? 'bad' : 'info')

/** Accounts that need a look: a login that expired, failed or is missing. */
export function accountsAttention(levels: Level[]): number {
  return levels.filter((l) => l === 'bad' || l === 'warn').length
}

export type HealthRow = { id: string; name: TextKey; value: { key: TextKey; params?: Record<string, string | number> } | { raw: string } | null; pill: TextKey; tone: Tone }

/** Rows of the System health card. Text is chosen here as keys, so the screen only translates. */
export function healthRows(tools: Tool[], conn: Connections | null, state: AppState, update: UpdateState, ready = true): HealthRow[] {
  const unknown: TextKey = ready ? 'dash.h.unavailable' : 'dash.h.checking'
  const tool = (id: ToolId): Tool | undefined => tools.find((x) => x.id === id)
  const rows: HealthRow[] = []
  const git = tool('git')
  rows.push(git?.ok
    ? { id: 'git', name: 'dash.h.git', value: git.version ? { raw: git.version } : null, pill: 'dash.h.healthy', tone: 'ok' }
    : { id: 'git', name: 'dash.h.git', value: null, pill: git ? 'dash.h.missing' : unknown, tone: git ? 'bad' : 'info' })
  const gh = tool('gh')
  rows.push(gh?.ok
    ? { id: 'gh', name: 'dash.h.gh', value: gh.version ? { raw: `gh ${gh.version}` } : null, pill: 'dash.h.healthy', tone: 'ok' }
    : { id: 'gh', name: 'dash.h.gh', value: null, pill: gh ? 'dash.h.notinstalled' : unknown, tone: gh ? 'warn' : 'info' })
  const helper = tool('credential-helper')
  const signedIn = conn ? state.accounts.filter((a) => conn.gcm.includes(a.username.toLowerCase())).length : -1
  rows.push(helper?.ok
    ? { id: 'credential-helper', name: 'dash.h.credentials', value: signedIn >= 0 ? { key: signedIn === 1 ? 'dash.h.signedin.one' : 'dash.h.signedin.other', params: { n: signedIn } } : { raw: helper.note }, pill: 'dash.h.healthy', tone: 'ok' }
    : { id: 'credential-helper', name: 'dash.h.credentials', value: null, pill: helper ? 'dash.h.notset' : unknown, tone: helper ? 'warn' : 'info' })
  const agent = tool('ssh-agent')
  const keys = /^(\d+) keys?$/.exec(agent?.note ?? '')
  rows.push(agent?.ok
    ? { id: 'ssh-agent', name: 'dash.h.agent', value: keys ? { key: keys[1] === '1' ? 'dash.h.keys.one' : 'dash.h.keys.other', params: { n: Number(keys[1]) } } : { key: 'dash.h.nokeys' }, pill: 'dash.h.healthy', tone: 'ok' }
    : { id: 'ssh-agent', name: 'dash.h.agent', value: agent ? { key: 'dash.h.notrunning' } : null, pill: agent ? 'dash.h.start' : unknown, tone: agent ? 'warn' : 'info' })
  rows.push(updateRow(update))
  return rows
}

function updateRow(u: UpdateState): HealthRow {
  const name: TextKey = 'dash.h.updates'
  switch (u.step) {
    case 'current': return { id: 'updates', name, value: u.version ? { key: 'dash.h.latest', params: { version: u.version } } : null, pill: 'dash.h.uptodate', tone: 'ok' }
    case 'available': return { id: 'updates', name, value: { key: 'dash.h.available', params: { version: u.info.latest ?? '' } }, pill: 'dash.h.update', tone: 'info' }
    case 'working': return { id: 'updates', name, value: null, pill: 'dash.h.updating', tone: 'info' }
    case 'error': return { id: 'updates', name, value: null, pill: 'dash.h.updatefailed', tone: 'warn' }
    case 'off': return { id: 'updates', name, value: null, pill: 'dash.h.updatesoff', tone: 'info' }
    default: return { id: 'updates', name, value: null, pill: 'dash.h.checking', tone: 'info' }
  }
}

/** Health card header: how many rows are not healthy. */
export const warningsIn = (rows: HealthRow[]): number => rows.filter((r) => r.tone === 'warn' || r.tone === 'bad').length

/** "2 minutes ago" as a key, from seconds since 1970. */
export function agoAt(at: number, now: number): { key: 'now' | 'minutes' | 'hours' | 'days' | 'date'; n: number } {
  return ago(new Date(at * 1000).toISOString(), now)
}

export type QuickAction = 'clone' | 'scan' | 'fetch' | 'account'
export const QUICK: { id: QuickAction; icon: string }[] = [
  { id: 'clone', icon: 'M12 4v12m0 0l-5-5m5 5l5-5M5 20h14' },
  { id: 'scan', icon: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z' },
  { id: 'fetch', icon: 'M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6' },
  { id: 'account', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.6-7 8-7s8 3 8 7' },
]

/** `#/projects?do=clone` asks that page to open its Clone window. Other values are ignored. */
export type PageDo = 'clone' | 'scan' | 'add'
export function doFromHash(hash: string): PageDo | '' {
  const q = hash.split('?')[1] ?? ''
  const v = new URLSearchParams(q).get('do')
  return v === 'clone' || v === 'scan' || v === 'add' ? v : ''
}
