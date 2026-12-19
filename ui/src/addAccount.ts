import type { TextKey } from './i18n'

/** The four ways to sign in (step 1 of the Add account dialog). */
export type Method = 'browser' | 'gh' | 'ssh-new' | 'ssh-existing'
export const METHODS: { id: Method; title: TextKey; body: TextKey }[] = [
  { id: 'gh', title: 'add.method.gh', body: 'add.method.gh.body' },
  { id: 'browser', title: 'add.method.browser', body: 'add.method.browser.body' },
  { id: 'ssh-new', title: 'add.method.sshNew', body: 'add.method.sshNew.body' },
  { id: 'ssh-existing', title: 'add.method.sshExisting', body: 'add.method.sshExisting.body' },
]

/** The colours the engine accepts (engine/daily.go accountColors, without the empty "none"). */
export const COLORS = ['#8b5cf6', '#22d3ee', '#f472b6', '#4ade80', '#fbbf24', '#60a5fa', '#fb7185'] as const

export type Draft = {
  step: 1 | 2 | 3 | 4
  method: Method | null
  username: string
  /** Path of the private SSH key (made by Repodeck or picked by the user). */
  sshKey: string
  publicKey: string
  /** True once the sign-in of this method was checked, or (GitHub CLI) confirmed by the user. */
  signedIn: boolean
  /** Step 3: how the account looks and what it signs commits with. An empty label means "use the user name". */
  label: string
  color: string
  name: string
  email: string
  /** Step 4 */
  makeDefault: boolean
}

export const START: Draft = { step: 1, method: null, username: '', sshKey: '', publicKey: '', signedIn: false, label: '', color: COLORS[0], name: '', email: '', makeDefault: false }

// Same rule as the engine: letters, digits, "-" and "_", at most 39, not starting with a symbol.
const USER = /^[A-Za-z0-9][A-Za-z0-9_-]{0,38}$/

export function usernameError(raw: string, existing: string[]): TextKey | null {
  const u = raw.trim()
  if (u === '') return 'add.user.empty'
  if (!USER.test(u)) return 'add.user.bad'
  if (existing.some((e) => e.toLowerCase() === u.toLowerCase())) return 'add.user.taken'
  return null
}

export const usesSsh = (m: Method | null): boolean => m === 'ssh-new' || m === 'ssh-existing'

export function canLeaveStep1(d: Draft, existing: string[]): boolean {
  return d.method !== null && usernameError(d.username, existing) === null
}

export function canLeaveStep2(d: Draft): boolean {
  return d.signedIn
}

/** The body for an engine sign-in action. No account id: the account is not saved yet (see engine/draft.go). */
export function draftBody(d: Draft): { profile: { username: string; sshKey: string } } {
  return { profile: { username: d.username.trim(), sshKey: d.sshKey.trim() } }
}

/**
 * Changing the method or the user name starts the sign-in over (key, public key and "signed in" are cleared),
 * so an old "signed in" can never carry over to another account. Typing a new key path only clears "signed in".
 */
export function edit(d: Draft, change: Partial<Pick<Draft, 'method' | 'username' | 'sshKey'>>): Draft {
  const next = { ...d, ...change }
  const who = (change.method !== undefined && change.method !== d.method) || (change.username !== undefined && change.username !== d.username)
  if (who) return { ...next, sshKey: change.sshKey ?? '', publicKey: '', signedIn: false }
  if (change.sshKey !== undefined && change.sshKey !== d.sshKey) return { ...next, signedIn: false }
  return next
}

/** Step 3 needs a commit name and an email with an @ (the engine checks the same). */
export function identityError(d: Draft): TextKey | null {
  if (d.name.trim() === '') return 'add.name.empty'
  if (!/^[^@\s]+@[^@\s]+$/.test(d.email.trim())) return 'add.email.bad'
  return null
}

export function canLeaveStep3(d: Draft): boolean {
  return identityError(d) === null
}

/** The account as the engine's `save` action wants it. No id: this is a new account. */
export function saveBody(d: Draft): { profile: { label: string; username: string; name: string; email: string; sshKey: string; color: string } } {
  const username = d.username.trim()
  return { profile: { label: d.label.trim() || username, username, name: d.name.trim(), email: d.email.trim(), sshKey: usesSsh(d.method) ? d.sshKey.trim() : '', color: d.color } }
}

/** Which way to sign in Repodeck suggests: GitHub CLI when `gh` is installed (one click), otherwise the browser, which always works with Git Credential Manager. */
export function recommendedMethod(ghInstalled: boolean): Method {
  return ghInstalled ? 'gh' : 'browser'
}

/** The no-reply address of GitHub ends like this; the checkbox on step 3 is on exactly when the email is one. */
export const isNoReply = (email: string): boolean => /@users\.noreply\.github\.com$/i.test(email.trim())

export const STEP_TITLES: Record<1 | 2 | 3 | 4, TextKey> = { 1: 'add.stepTitle.1', 2: 'add.stepTitle.2', 3: 'add.stepTitle.3', 4: 'add.stepTitle.4' }

/** The lines of the "ready" screen after saving. `ok` lines get a tick, the others a mark. */
export type ReadyLine = { key: TextKey; ok: boolean }
export function readyLines(d: Draft): ReadyLine[] {
  const lines: ReadyLine[] = [
    { key: d.method === 'gh' ? 'add.ready.gh' : d.method === 'browser' ? 'add.ready.browser' : 'add.ready.ssh', ok: true },
    { key: 'add.ready.identity', ok: true },
  ]
  if (d.makeDefault) lines.push({ key: 'add.ready.default', ok: true })
  if (!usesSsh(d.method)) lines.push({ key: 'add.ready.noSsh', ok: false })
  return lines
}
