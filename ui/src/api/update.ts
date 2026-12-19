/** Updates: ask the engine, then hand the verified file to the desktop window. Nothing here installs without a click. */
import type { Engine, InstallKind } from './engine'

export type UpdateInfo = {
  enabled: boolean
  failed?: boolean
  reason?: string
  available?: boolean
  current: string
  latest?: string
  notes?: string
  asset?: { name: string; size: number }
}

export type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>

export type Progress = { done: number; total: number }

export type UpdateState =
  | { step: 'idle' }
  | { step: 'checking' }
  | { step: 'current'; version: string }
  | { step: 'off'; reason: string }
  | { step: 'available'; info: UpdateInfo }
  | { step: 'working'; info: UpdateInfo; phase: 'downloading' | 'installing'; progress?: Progress }
  | { step: 'error'; message: string; info?: UpdateInfo }

export const CHECK_EVERY_MS = 24 * 60 * 60 * 1000

export function getInvoke(root: { __TAURI__?: { core?: { invoke?: Invoke } } } = window as never): Invoke | null {
  const f = root.__TAURI__?.core?.invoke
  return typeof f === 'function' ? f : null
}

/** What the window should show for an answer of the engine. A failed check is quiet: being offline is normal. */
export function stateFromCheck(info: UpdateInfo): UpdateState {
  if (!info.enabled) return { step: 'off', reason: info.reason ?? 'Updates are off.' }
  if (info.failed) return { step: 'current', version: info.current }
  if (info.available && info.latest) return { step: 'available', info }
  return { step: 'current', version: info.current }
}

const aborted = (e: unknown): boolean => e instanceof Error && e.name === 'AbortError'

/** Asks the engine. A cancelled check goes back to "idle", any other failure is quiet (being offline is normal). */
export async function checkForUpdate(engine: Engine, kind: InstallKind, signal?: AbortSignal): Promise<UpdateState> {
  try {
    return stateFromCheck(await engine.call<UpdateInfo>('update-check', { kind }, signal))
  } catch (e) {
    return aborted(e) ? { step: 'idle' } : { step: 'current', version: '' }
  }
}

export function parseProgress(raw: unknown): Progress | null {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0)
  const total = n(r.total)
  return r.active === true && total > 0 ? { done: Math.min(n(r.done), total), total } : null
}

export const percentOf = (p: Progress): number => (p.total > 0 ? Math.min(100, Math.floor((p.done / p.total) * 100)) : 0)
/** "11.8 of 18.4 MB". One decimal; a small file shows in KB. */
export function sizeLine(p: Progress): string {
  const mb = (b: number) => (b / 1048576).toFixed(1)
  return p.total < 1048576 ? `${Math.round(p.done / 1024)} of ${Math.round(p.total / 1024)} KB` : `${mb(p.done)} of ${mb(p.total)} MB`
}
export const sizeMb = (bytes: number): string => (bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`)

/** The first sentence or two of the release notes, short enough for a card. Markdown marks are dropped. */
export function notesLine(notes: string | undefined): string {
  const plain = (notes ?? '').replace(/^#+\s*/gm, '').replace(/[*_`>]/g, '').replace(/\s+/g, ' ').trim()
  return plain.length > 160 ? plain.slice(0, 157).trimEnd() + '…' : plain
}

const message = (e: unknown, fallback: string) => (typeof e === 'string' ? e : e instanceof Error ? e.message : fallback)

/**
 * The click on "Update and restart": the engine downloads and verifies the file, then the window installs it.
 * On success the program closes, so this only returns when something went wrong or the window cannot install.
 */
export async function applyUpdate(engine: Engine, kind: InstallKind, invoke: Invoke | null, info: UpdateInfo, onState: (s: UpdateState) => void, signal?: AbortSignal): Promise<void> {
  if (!invoke) {
    onState({ step: 'error', message: 'Updates can only be installed from the Repodeck window.', info })
    return
  }
  onState({ step: 'working', info, phase: 'downloading' })
  let path: string
  try {
    const r = await engine.call<{ path: string }>('update-download', { kind }, signal)
    path = r.path
  } catch (e) {
    onState(aborted(e) ? { step: 'available', info } : { step: 'error', message: message(e, 'The download failed.'), info })
    return
  }
  onState({ step: 'working', info, phase: 'installing' })
  try {
    await invoke('install_update', { path })
  } catch (e) {
    onState({ step: 'error', message: message(e, 'The update could not be installed.'), info })
  }
}
