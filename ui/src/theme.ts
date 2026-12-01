export type Theme = 'dark' | 'light'

const KEY = 'repodeck-theme'

export function parseTheme(value: unknown): Theme {
  return value === 'light' ? 'light' : 'dark'
}

export function loadTheme(): Theme {
  try {
    return parseTheme(localStorage.getItem(KEY))
  } catch {
    return 'dark' // storage can be blocked
  }
}

export function saveTheme(theme: Theme): void {
  try {
    localStorage.setItem(KEY, theme)
  } catch {
    /* the theme still applies for this session */
  }
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme
}
