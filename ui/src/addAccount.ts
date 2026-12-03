import type { TextKey } from './i18n'

/** The four ways to sign in (step 1 of the Add account dialog). */
export type Method = 'browser' | 'gh' | 'ssh-new' | 'ssh-existing'
export const METHODS: { id: Method; title: TextKey; body: TextKey }[] = [
  { id: 'browser', title: 'add.method.browser', body: 'add.method.browser.body' },
  { id: 'gh', title: 'add.method.gh', body: 'add.method.gh.body' },
  { id: 'ssh-new', title: 'add.method.sshNew', body: 'add.method.sshNew.body' },
  { id: 'ssh-existing', title: 'add.method.sshExisting', body: 'add.method.sshExisting.body' },
]

export type Draft = {
  step: 1 | 2 | 3
  method: Method | null
  username: string
  /** Path of the private SSH key (made by Repodeck or picked by the user). */
  sshKey: string
  publicKey: string
  /** True once the sign-in of this method was checked, or (GitHub CLI) confirmed by the user. */
  signedIn: boolean
}

export const START: Draft = { step: 1, method: null, username: '', sshKey: '', publicKey: '', signedIn: false }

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
