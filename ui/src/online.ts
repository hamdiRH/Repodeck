/** Whether the computer is online, and when it last was (for the offline banner). The engine runs on this computer, so only GitHub-bound actions wait. */
export type OnlineState = { online: boolean; since: number | null }

export const clock = (at: number, locale?: string): string => new Date(at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })

/** The next state after the browser says online or offline. A change to offline remembers the last time we were online. */
export function nextOnline(prev: OnlineState, online: boolean, now: number): OnlineState {
  if (online) return { online: true, since: null }
  if (!prev.online) return prev
  return { online: false, since: now }
}
