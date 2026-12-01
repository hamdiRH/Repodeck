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

export type UpdateState =
  | { step: 'idle' }
  | { step: 'checking' }
  | { step: 'current'; version: string }
  | { step: 'off'; reason: string }
  | { step: 'available'; info: UpdateInfo }
  | { step: 'working'; info: UpdateInfo; phase: 'downloading' | 'installing' }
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

export async function checkForUpdate(engine: Engine, kind: InstallKind): Promise<UpdateState> {
  try {
    return stateFromCheck(await engine.call<UpdateInfo>('update-check', { kind }))
  } catch {
    return { step: 'current', version: '' }
  }
}

const message = (e: unknown, fallback: string) => (typeof e === 'string' ? e : e instanceof Error ? e.message : fallback)

/**
 * The click on "Update and restart": the engine downloads and verifies the file, then the window installs it.
 * On success the program closes, so this only returns when something went wrong or the window cannot install.
 */
export async function applyUpdate(engine: Engine, kind: InstallKind, invoke: Invoke | null, info: UpdateInfo, onState: (s: UpdateState) => void): Promise<void> {
  if (!invoke) {
    onState({ step: 'error', message: 'Updates can only be installed from the Repodeck window.', info })
    return
  }
  onState({ step: 'working', info, phase: 'downloading' })
  let path: string
  try {
    const r = await engine.call<{ path: string }>('update-download', { kind })
    path = r.path
  } catch (e) {
    onState({ step: 'error', message: message(e, 'The download failed.'), info })
    return
  }
  onState({ step: 'working', info, phase: 'installing' })
  try {
    await invoke('install_update', { path })
  } catch (e) {
    onState({ step: 'error', message: message(e, 'The update could not be installed.'), info })
  }
}
