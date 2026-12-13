import { en, type TextKey } from './en'
import { fr } from './fr'

export type { TextKey }
export type Locale = 'en' | 'fr' | 'ar'
type Table = Partial<Record<TextKey, string>>

/** Other languages register here. A missing key falls back to English, never to a blank. */
const tables: Record<Locale, Table> = { en, fr, ar: {} }
let current: Locale = 'en'

export function setLocale(l: Locale): void {
  current = l
}
/** The language of a saved choice. Anything unknown is English. */
export function localeOf(v: string | undefined): Locale {
  return v === 'fr' || v === 'ar' ? v : 'en'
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

type PluralBase = TextKey extends infer K ? (K extends `${infer B}.one` ? B : never) : never

/** English says "one" for 1 only. French also says "one" for 0 (0 projet, 1 projet, 2 projets). */
export function isOne(n: number, locale: Locale): boolean {
  return locale === 'fr' ? n === 0 || n === 1 : n === 1
}

/** Picks the `.one` or `.other` text by count, by the rule of the current language. `{n}` is filled in. */
export function tn(base: PluralBase, n: number, params: Record<string, string | number> = {}): string {
  return t(`${base}.${isOne(n, current) ? 'one' : 'other'}` as TextKey, { n, ...params })
}
