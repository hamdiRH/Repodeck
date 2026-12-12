import type { AppState } from './api/state'
import { getInvoke, type Invoke } from './api/update'

/**
 * Closing the window keeps Repodeck in the tray only when the person wants it AND the tray icon is really there.
 * Without an icon a hidden window could never be brought back.
 */
export function keepInTray(s: Pick<AppState, 'tray' | 'trayKeep'> | null): boolean {
  return !!s && s.tray && s.trayKeep
}

/** Tells the desktop program what closing the window should do. Does nothing in a normal browser. */
export async function sendKeepInTray(on: boolean, invoke: Invoke | null = getInvoke()): Promise<boolean> {
  if (!invoke) return false
  try {
    await invoke('set_keep_in_tray', { on })
    return true
  } catch {
    return false
  }
}
