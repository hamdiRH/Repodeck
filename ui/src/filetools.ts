/** Reading tools for one file (Workspace v2, diff tools): the whole file, who wrote each line, and the commits that touched it. */

export type FileTab = 'diff' | 'file' | 'blame' | 'history'
export const FILE_TABS: FileTab[] = ['diff', 'file', 'blame', 'history']

export type FileText = { text: string; binary: boolean; cut: boolean }
export type BlameLine = { n: number; hash: string; author: string; date: string; summary: string; text: string }
export type FileCommit = { hash: string; author: string; date: string; subject: string }

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})
const objs = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : [])

export function parseFileText(raw: unknown): FileText {
  const f = rec(rec(raw).file)
  return { text: str(f.text), binary: f.binary === true, cut: f.cut === true }
}

export function parseBlame(raw: unknown): { lines: BlameLine[]; cut: boolean } {
  const r = rec(raw)
  const lines = objs(r.blame).map((x) => ({
    n: typeof x.n === 'number' ? Math.floor(x.n) : 0, hash: str(x.hash), author: str(x.author), date: str(x.date), summary: str(x.summary), text: str(x.text),
  })).filter((x) => x.n > 0)
  return { lines, cut: r.cut === true }
}

export function parseFileLog(raw: unknown): FileCommit[] {
  return objs(rec(raw).log).map((x) => ({ hash: str(x.hash), author: str(x.author), date: str(x.date), subject: str(x.subject) })).filter((x) => x.hash !== '')
}

/** Blame is shown in groups: the author and message appear once, on the first line of a run from the same commit. */
export type BlameRow = BlameLine & { first: boolean }
export function blameRows(lines: BlameLine[]): BlameRow[] {
  return lines.map((l, i) => ({ ...l, first: i === 0 || lines[i - 1]!.hash !== l.hash }))
}

/** The lines of a file for the file view. A final newline does not make an extra empty line. */
export function textLines(text: string): string[] {
  if (text === '') return []
  const all = text.split('\n')
  if (all[all.length - 1] === '') all.pop()
  return all.map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l))
}
