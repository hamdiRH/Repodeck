export type Theme = 'dark' | 'light'
/** What the person chose. "system" follows Windows. */
export type ThemePref = Theme | 'system'

const KEY = 'repodeck-theme'

export function parseTheme(value: unknown): Theme {
  return value === 'light' ? 'light' : 'dark'
}

export function parseThemePref(value: unknown): ThemePref {
  return value === 'light' || value === 'system' ? value : 'dark'
}

/** The theme to draw. "system" asks Windows; when that is unknown the app stays dark. */
export function resolveTheme(pref: ThemePref, systemDark: boolean): Theme {
  return pref === 'system' ? (systemDark ? 'dark' : 'light') : pref
}

export function loadThemePref(): ThemePref {
  try {
    return parseThemePref(localStorage.getItem(KEY))
  } catch {
    return 'dark' // storage can be blocked
  }
}

export function loadTheme(): Theme {
  return parseTheme(loadThemePref())
}

export function saveTheme(theme: ThemePref): void {
  try {
    localStorage.setItem(KEY, theme)
  } catch {
    /* the theme still applies for this session */
  }
}

export function systemPrefersDark(): boolean {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  } catch {
    return true
  }
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme
}
