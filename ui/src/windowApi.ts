/** Window actions for the custom title bar. They work inside the Tauri window (withGlobalTauri) and do nothing in a normal browser. */
export type AppWindow = {
  minimize: () => Promise<void>
  toggleMaximize: () => Promise<void>
  close: () => Promise<void>
  startDragging: () => Promise<void>
}

type TauriGlobal = { window?: { getCurrentWindow?: () => AppWindow } }

export function getAppWindow(root: { __TAURI__?: TauriGlobal } = window as unknown as { __TAURI__?: TauriGlobal }): AppWindow | null {
  const get = root.__TAURI__?.window?.getCurrentWindow
  if (typeof get !== 'function') return null
  try {
    return get()
  } catch {
    return null
  }
}

export const inDesktopWindow = (root?: { __TAURI__?: TauriGlobal }): boolean => getAppWindow(root) !== null
