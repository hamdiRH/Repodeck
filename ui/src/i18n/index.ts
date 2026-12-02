import { en, type TextKey } from './en'

export type { TextKey }
export type Locale = 'en' | 'fr' | 'ar'
type Table = Partial<Record<TextKey, string>>

/** Other languages register here. A missing key falls back to English, never to a blank. */
const tables: Record<Locale, Table> = { en, fr: {}, ar: {} }
let current: Locale = 'en'

export function setLocale(l: Locale): void {
  current = l
}
export function getLocale(): Locale {
  return current
}
export function hasKey(k: string): k is TextKey {
  return Object.prototype.hasOwnProperty.call(en, k)
}

/** Looks a text up by key. `{name}` slots are filled from `params`; a slot with no value stays visible so the mistake is noticed. */
export function t(key: TextKey, params: Record<string, string | number> = {}, locale: Locale = current): string {
  const raw = tables[locale][key] ?? en[key]
  return raw.replace(/\{([a-zA-Z]+)\}/g, (m, name: string) => (name in params ? String(params[name]) : m))
}

/** Register a language table (used by the French and Arabic files later, and by tests). */
export function registerLocale(l: Locale, table: Table): void {
  tables[l] = table
}
