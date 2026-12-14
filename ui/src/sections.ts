import { refChips, type Commit, type Ref } from './workspace'

/** The sections of the left column: which are open, where a click jumps to, and the pull request list. */

export type SectionId = 'local' | 'remote' | 'stashes' | 'tags' | 'pulls'
export const SECTIONS: SectionId[] = ['local', 'remote', 'stashes', 'tags', 'pulls']
export type Open = Record<SectionId, boolean>

const KEY = 'repodeck-sections'
export const ALL_OPEN: Open = { local: true, remote: true, stashes: true, tags: true, pulls: true }

/** A missing or damaged saved value opens everything; a section the file does not mention stays open. */
export function parseOpen(value: unknown): Open {
  const out = { ...ALL_OPEN }
  try {
    const raw = typeof value === 'string' ? (JSON.parse(value) as unknown) : null
    if (raw && typeof raw === 'object') {
      for (const id of SECTIONS) if ((raw as Record<string, unknown>)[id] === false) out[id] = false
    }
  } catch {
    /* damaged: keep the defaults */
  }
  return out
}

export function loadOpen(): Open {
  try {
    return parseOpen(localStorage.getItem(KEY))
  } catch {
    return { ...ALL_OPEN } // storage can be blocked
  }
}

export function saveOpen(open: Open): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(open))
  } catch {
    /* it still applies for this session */
  }
}

export const toggleOpen = (open: Open, id: SectionId): Open => ({ ...open, [id]: !open[id] })

/** While the filter box has text, every section shows its matches, whatever was folded. */
export const isShown = (open: Open, id: SectionId, filter: string): boolean => open[id] || filter.trim() !== ''

/** The commit a branch, remote branch or tag points at, when it is in the loaded history; '' when it is further back. */
export function jumpTarget(ref: Pick<Ref, 'hash' | 'name' | 'kind'>, commits: Commit[]): string {
  if (ref.hash !== '' && commits.some((c) => c.hash === ref.hash)) return ref.hash
  // an annotated tag points at its own object, so look at the labels of each commit as well
  const found = commits.find((c) => refChips(c.refs).some((chip) => chip.label === ref.name && (ref.kind === 'tag' ? chip.kind === 'tag' : chip.kind !== 'tag')))
  return found ? found.hash : ''
}

/** What double click does: switch to it, when that is allowed. Nothing for the branch you are on. */
export const canSwitch = (ref: Pick<Ref, 'kind' | 'current'>, operation: string): boolean => operation === '' && !(ref.kind === 'local' && ref.current)

export type Pull = { number: number; title: string; branch: string; author: string; draft: boolean; url: string }
export type PullNote = '' | 'no-gh' | 'no-remote' | 'failed'
export type Pulls = { pulls: Pull[]; note: PullNote }

const str = (v: unknown): string => (typeof v === 'string' ? v : '')

export function parsePulls(raw: unknown): Pulls {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const note: PullNote = r.note === 'no-gh' || r.note === 'no-remote' || r.note === 'failed' ? r.note : ''
  const list = Array.isArray(r.pulls) ? r.pulls : []
  const pulls = list
    .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
    .map((x) => ({ number: typeof x.number === 'number' ? Math.floor(x.number) : 0, title: str(x.title), branch: str(x.branch), author: str(x.author), draft: x.draft === true, url: str(x.url) }))
    .filter((x) => x.number > 0 && /^https:\/\/github\.com\//.test(x.url))
  return { pulls, note }
}

/** What the top bar's chip shows: how many pull requests are open and how many of them are drafts. Nothing (null) while unknown, when GitHub could not answer, or when there are none. */
export function pullChip(data: Pulls | null): { n: number; drafts: number } | null {
  if (!data || data.note !== '' || data.pulls.length === 0) return null
  return { n: data.pulls.length, drafts: data.pulls.filter((p) => p.draft).length }
}

export function filterPulls(pulls: Pull[], query: string): Pull[] {
  const q = query.trim().toLowerCase()
  return q === '' ? pulls : pulls.filter((p) => p.title.toLowerCase().includes(q) || p.branch.toLowerCase().includes(q) || p.author.toLowerCase().includes(q) || `#${p.number}`.includes(q))
}

/** The commit a pull request leads to: the tip of its branch on GitHub, or the one on this computer. */
export function pullTarget(pull: Pull, refs: Ref[], commits: Commit[]): string {
  const names = [`origin/${pull.branch}`, pull.branch]
  for (const name of names) {
    const ref = refs.find((r) => r.kind !== 'tag' && r.name === name)
    const hash = ref ? jumpTarget(ref, commits) : ''
    if (hash !== '') return hash
  }
  return ''
}
