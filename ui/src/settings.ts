import type { Project } from './api/state'
import type { UpdateState } from './api/update'
import type { TextKey } from './i18n'
import type { ThemePref } from './theme'

export const THEMES: { id: ThemePref; label: TextKey }[] = [
  { id: 'dark', label: 'set.theme.dark' },
  { id: 'light', label: 'set.theme.light' },
  { id: 'system', label: 'set.theme.system' },
]

/** French is ready (patch 0059). Arabic is listed but cannot be chosen until its texts and right-to-left layout are done (patch 0060). */
export const LANGS: { id: string; label: string; ready: boolean }[] = [
  { id: 'en', label: 'English', ready: true },
  { id: 'fr', label: 'Français', ready: true },
  { id: 'ar', label: 'العربية', ready: true },
]

export const TERMINALS: { id: string; label: TextKey }[] = [
  { id: 'auto', label: 'set.term.auto' },
  { id: 'wt', label: 'set.term.wt' },
  { id: 'cmder', label: 'set.term.cmder' },
  { id: 'cmd', label: 'set.term.cmd' },
]

/** The safety rules the engine always follows. Shown for reading only. */
export const RULES: TextKey[] = ['set.rule.pull', 'set.rule.force', 'set.rule.untracked', 'set.rule.copy', 'set.rule.commit', 'set.rule.stale', 'set.rule.undo']

const norm = (p: string): string => p.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()

/** How many listed projects sit inside each scan folder (a project inside two folders counts for both). */
export function projectsIn(folders: string[], projects: Pick<Project, 'path'>[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const f of folders) {
    const base = norm(f)
    out[f] = projects.filter((p) => { const x = norm(p.path); return x === base || x.startsWith(base + '\\') }).length
  }
  return out
}

/** The folder list after adding one. Returns null for a folder that is already there. */
export function withFolder(folders: string[], path: string): string[] | null {
  const clean = path.trim().replace(/^"|"$/g, '')
  if (clean === '' || folders.some((f) => norm(f) === norm(clean))) return null
  return [...folders, clean]
}

export const withoutFolder = (folders: string[], path: string): string[] => folders.filter((f) => f !== path)

export type UpdateLine = { key: TextKey; params: Record<string, string>; tone: 'ok' | 'info' | 'warn' | 'bad' | 'muted'; canApply: boolean }

/** What the Updates card says about the last check. */
export function updateLine(u: UpdateState): UpdateLine {
  switch (u.step) {
    case 'checking': return { key: 'set.upd.checking', params: {}, tone: 'muted', canApply: false }
    case 'current': return { key: 'set.upd.current', params: {}, tone: 'ok', canApply: false }
    case 'off': return { key: 'set.upd.off', params: { reason: u.reason }, tone: 'info', canApply: false }
    case 'available': return { key: 'set.upd.available', params: { version: u.info.latest ?? '' }, tone: 'warn', canApply: true }
    case 'working': return { key: 'set.upd.working', params: {}, tone: 'info', canApply: false }
    case 'error': return { key: 'set.upd.error', params: { reason: u.message }, tone: 'bad', canApply: !!u.info }
    default: return { key: 'set.upd.idle', params: {}, tone: 'muted', canApply: false }
  }
}

export const EDITORS: { id: string; label: TextKey }[] = [
  { id: 'code', label: 'set.editor.code' },
  { id: 'cursor', label: 'set.editor.cursor' },
  { id: 'custom', label: 'set.editor.custom' },
]

/** True when the editor program box is needed. */
export const needsEditorPath = (editor: string): boolean => editor === 'custom'

/** The name on the Open in editor button of a project. A custom program is just called Editor. */
export const editorLabel = (editor: string): TextKey => (editor === 'cursor' ? 'set.editor.cursor' : editor === 'custom' ? 'projp.editor' : 'set.editor.code')

/** True when the Cmder path box is needed. */
export const needsCmderPath = (terminal: string): boolean => terminal === 'cmder'
