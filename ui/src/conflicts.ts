import type { TextKey } from './i18n'
import type { Change, WorkView } from './workspace'

/** The conflict screen. It reads a conflicted file with its markers, lets the user choose per conflict, and builds the result. */

export type Seg =
  | { kind: 'text'; lines: string[] }
  | { kind: 'conflict'; ours: string[]; theirs: string[]; oursLabel: string; theirsLabel: string; raw: string[] }
export type Parsed = { segs: Seg[]; eol: '\n' | '\r\n'; finalEol: boolean; count: number }
export type Pick = 'mine' | 'theirs' | 'both'

const OPEN = /^<{7}(?: (.*))?$/
const BASE = /^\|{7}(?: .*)?$/
const MID = /^={7}$/
const CLOSE = /^>{7}(?: (.*))?$/
export const hasMarkers = (text: string): boolean => /^(<{7}|>{7})( |\r?$)/m.test(text)

/** Reads the markers Git wrote. Returns null when there are none or they are broken, so the screen offers whole-file choices instead of guessing. */
export function parseConflictText(text: string): Parsed | null {
  if (text === '') return null
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const finalEol = text.endsWith('\n')
  const lines = text.split(/\r?\n/)
  if (finalEol) lines.pop()
  const segs: Seg[] = []
  let plain: string[] = []
  let count = 0
  for (let i = 0; i < lines.length; i++) {
    const open = OPEN.exec(lines[i]!)
    if (!open) {
      if (CLOSE.test(lines[i]!)) return null // a closing marker with no opening one
      plain.push(lines[i]!)
      continue
    }
    const raw = [lines[i]!]
    const ours: string[] = []
    const theirs: string[] = []
    let part: 'ours' | 'base' | 'theirs' = 'ours'
    let closed = ''
    let done = false
    for (i++; i < lines.length; i++) {
      const l = lines[i]!
      raw.push(l)
      if (part === 'ours' && BASE.test(l)) { part = 'base'; continue }
      if ((part === 'ours' || part === 'base') && MID.test(l)) { part = 'theirs'; continue }
      const close = part === 'theirs' ? CLOSE.exec(l) : null
      if (close) { closed = close[1] ?? ''; done = true; break }
      if (OPEN.test(l)) return null
      if (part === 'ours') ours.push(l)
      else if (part === 'theirs') theirs.push(l)
    }
    if (!done || part !== 'theirs') return null
    if (plain.length > 0 || segs.length === 0) segs.push({ kind: 'text', lines: plain })
    plain = []
    segs.push({ kind: 'conflict', ours, theirs, oursLabel: open[1] ?? '', theirsLabel: closed, raw })
    count++
  }
  if (count === 0) return null
  segs.push({ kind: 'text', lines: plain })
  return { segs, eol, finalEol, count }
}

/** During a merge, a cherry-pick or a revert, Git's "ours" is the user's work. During a rebase, and after restoring a stash, it is the other way round. */
export const mineIsOurs = (operation: string): boolean => operation !== 'rebase' && operation !== ''

export function sides(h: Extract<Seg, { kind: 'conflict' }>, operation: string): { mine: string[]; theirs: string[]; theirsName: string } {
  const o = mineIsOurs(operation)
  const name = (o ? h.theirsLabel : h.oursLabel).trim()
  return { mine: o ? h.ours : h.theirs, theirs: o ? h.theirs : h.ours, theirsName: name === 'HEAD' ? '' : name }
}

export type Line = { n: number; text: string; hunk: number }
export type Version = 'mine' | 'theirs' | 'result'

/** One version of the whole file, line by line. `hunk` is the number of the conflict a line belongs to, or -1. Undecided conflicts keep Git's markers in the result. */
export function lines(p: Parsed, version: Version, picks: (Pick | undefined)[], operation: string): Line[] {
  const out: Line[] = []
  let h = 0
  const add = (text: string, hunk: number) => out.push({ n: out.length + 1, text, hunk })
  for (const s of p.segs) {
    if (s.kind === 'text') { s.lines.forEach((l) => add(l, -1)); continue }
    const { mine, theirs } = sides(s, operation)
    const pick = picks[h]
    if (version === 'mine') mine.forEach((l) => add(l, h))
    else if (version === 'theirs') theirs.forEach((l) => add(l, h))
    else if (pick === 'mine') mine.forEach((l) => add(l, h))
    else if (pick === 'theirs') theirs.forEach((l) => add(l, h))
    else if (pick === 'both') [...mine, ...theirs].forEach((l) => add(l, h))
    else s.raw.forEach((l) => add(l, h))
    h++
  }
  return out
}

/** The text that will be saved for the file, with the file's own line endings. */
export function buildResult(p: Parsed, picks: (Pick | undefined)[], operation: string): string {
  const body = lines(p, 'result', picks, operation).map((l) => l.text).join(p.eol)
  return p.finalEol ? body + p.eol : body
}

/** The lines of one conflict with a few lines around it, for the three panes. */
export function region(all: Line[], hunk: number, context = 3): Line[] {
  const first = all.findIndex((l) => l.hunk === hunk)
  if (first < 0) return all.slice(0, context * 2)
  let last = first
  while (last + 1 < all.length && all[last + 1]!.hunk === hunk) last++
  return all.slice(Math.max(0, first - context), Math.min(all.length, last + 1 + context))
}

export const undecided = (p: Parsed, picks: (Pick | undefined)[]): number[] => Array.from({ length: p.count }, (_, i) => i).filter((i) => picks[i] === undefined)
export const nextUndecided = (p: Parsed, picks: (Pick | undefined)[], from: number): number => {
  const rest = undecided(p, picks)
  return rest.find((i) => i > from) ?? rest[0] ?? from
}

export const conflictFiles = (view: WorkView): Change[] => view.changes.filter((c) => c.code === 'U')

/** Operations the screen handles. */
export const CONFLICT_OPS = ['merge', 'rebase', 'cherry-pick', 'revert'] as const
export const isConflictOp = (operation: string): boolean => (CONFLICT_OPS as readonly string[]).includes(operation)
export const opKey = (operation: string, what: 'abort' | 'banner'): TextKey => `conflicts.${what}.${isConflictOp(operation) ? operation : 'merge'}` as TextKey

export type ContinueKey = 'conflicts.continue.merge' | 'conflicts.continue.rebase' | 'conflicts.continue.cherry-pick' | 'conflicts.continue.revert'
export const continueKey = (operation: string): ContinueKey => (isConflictOp(operation) ? `conflicts.continue.${operation}` : 'conflicts.continue.merge') as ContinueKey
export const readyKey = (operation: string): 'conflicts.continue.merge.ready' | 'conflicts.continue.rebase.ready' | 'conflicts.continue.cherry-pick.ready' | 'conflicts.continue.revert.ready' => `${continueKey(operation)}.ready` as 'conflicts.continue.merge.ready'
