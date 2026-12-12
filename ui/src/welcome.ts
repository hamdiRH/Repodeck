import type { AppState } from './api/state'
import type { Tool } from './dashboard'
import type { TextKey } from './i18n'

export type StepId = 'welcome' | 'check' | 'account' | 'projects'
export const STEPS: { id: StepId; label: TextKey }[] = [
  { id: 'welcome', label: 'wel.step.welcome' },
  { id: 'check', label: 'wel.step.check' },
  { id: 'account', label: 'wel.step.account' },
  { id: 'projects', label: 'wel.step.projects' },
]

/** The first-run steps show once: when the engine says they are not finished and there is nothing set up yet. Someone who already has accounts or projects never sees them. */
export function shouldWelcome(s: AppState | null): boolean {
  return !!s && !s.welcome && s.accounts.length === 0 && s.projects.length === 0
}

export const nextStep = (id: StepId): StepId => STEPS[Math.min(STEPS.length - 1, STEPS.findIndex((x) => x.id === id) + 1)]!.id
export const prevStep = (id: StepId): StepId => STEPS[Math.max(0, STEPS.findIndex((x) => x.id === id) - 1)]!.id
export const isLast = (id: StepId): boolean => id === STEPS[STEPS.length - 1]!.id

export type CheckId = 'git' | 'gh' | 'gcm'
export type CheckRow = { id: CheckId; found: boolean; optional: boolean; detail: string; help: string }

export const HELP: Record<CheckId, string> = { git: 'https://git-scm.com/download/win', gh: 'https://cli.github.com/', gcm: 'https://github.com/git-ecosystem/git-credential-manager' }

/** The three rows of "Check this computer". `tools` is empty when the engine could not say, and then nothing is marked missing. */
export function checkRows(tools: Tool[]): CheckRow[] {
  const tool = (id: string) => tools.find((x) => x.id === id)
  const git = tool('git'), gh = tool('gh'), helper = tool('credential-helper')
  const where = (x: Tool | undefined) => (x ? [x.version, x.path].filter(Boolean).join(' · ') : '')
  return [
    { id: 'git', found: !git || git.ok, optional: false, detail: where(git), help: HELP.git },
    { id: 'gh', found: !!gh && gh.ok, optional: true, detail: where(gh), help: HELP.gh },
    { id: 'gcm', found: !helper || helper.ok, optional: true, detail: helper?.ok ? helper.note : '', help: HELP.gcm },
  ]
}

/** Continue is blocked only when Git is known to be missing. */
export const canContinueCheck = (rows: CheckRow[]): boolean => rows.every((r) => r.optional || r.found)
