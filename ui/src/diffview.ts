/** Reading a unified diff into rows that can be drawn as one column or as two (Workspace v2, diff in the main panel). */

export type RowKind = 'add' | 'del' | 'ctx' | 'hunk' | 'note'
/** hunk: which hunk the row is in (-1 before the first); body: its place after the @@ line, counting from 0 (-1 for the @@ line itself). */
export type Row = { kind: RowKind; old: number | null; new: number | null; text: string; hunk: number; body: number }
export type ParsedDiff = { meta: string[]; rows: Row[]; binary: boolean; cut: boolean }

const META = /^(diff --git|index |--- |\+\+\+ |new file|deleted file|similarity|rename |old mode|new mode|copy )/

export function parseDiff(text: string, limit = 3000): ParsedDiff {
  const all = text.split('\n')
  if (all.length > 0 && all[all.length - 1] === '') all.pop()
  const meta: string[] = []
  const rows: Row[] = []
  let binary = false
  let oldNo = 0
  let newNo = 0
  let inHunk = false
  let cut = false
  let hunk = -1
  let body = 0
  for (const raw of all) {
    if (rows.length >= limit) { cut = true; break }
    const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw)
    if (h) {
      inHunk = true
      oldNo = Number(h[1])
      newNo = Number(h[2])
      hunk++
      body = 0
      rows.push({ kind: 'hunk', old: null, new: null, text: raw, hunk, body: -1 })
      continue
    }
    if (!inHunk) {
      if (/^Binary files .* differ$/.test(raw) || raw.startsWith('GIT binary patch')) binary = true
      if (META.test(raw) || binary || raw !== '') meta.push(raw)
      continue
    }
    if (raw.startsWith('\\')) rows.push({ kind: 'note', old: null, new: null, text: raw, hunk, body: body++ })
    else if (raw.startsWith('+')) rows.push({ kind: 'add', old: null, new: newNo++, text: raw.slice(1), hunk, body: body++ })
    else if (raw.startsWith('-')) rows.push({ kind: 'del', old: oldNo++, new: null, text: raw.slice(1), hunk, body: body++ })
    else rows.push({ kind: 'ctx', old: oldNo++, new: newNo++, text: raw.startsWith(' ') ? raw.slice(1) : raw, hunk, body: body++ })
  }
  return { meta, rows, binary, cut }
}

/** One line of the two-column view: the old side and the new side, or a hunk header or note across both. */
export type SplitRow = { span: Row | null; left: Row | null; right: Row | null }

/** Removed lines stand beside the added lines that replace them; extra ones stand beside an empty space. */
export function splitRows(rows: Row[]): SplitRow[] {
  const out: SplitRow[] = []
  let i = 0
  while (i < rows.length) {
    const r = rows[i]!
    if (r.kind === 'hunk' || r.kind === 'note') { out.push({ span: r, left: null, right: null }); i++; continue }
    if (r.kind === 'ctx') { out.push({ span: null, left: r, right: r }); i++; continue }
    const dels: Row[] = []
    const adds: Row[] = []
    while (i < rows.length && rows[i]!.kind === 'del') dels.push(rows[i++]!)
    while (i < rows.length && rows[i]!.kind === 'add') adds.push(rows[i++]!)
    const n = Math.max(dels.length, adds.length)
    for (let k = 0; k < n; k++) out.push({ span: null, left: dels[k] ?? null, right: adds[k] ?? null })
  }
  return out
}

/** The index of the first line of each block of changes (a run of added or removed lines). */
export function changeStarts<T>(items: T[], changed: (x: T) => boolean): number[] {
  const starts: number[] = []
  items.forEach((x, i) => { if (changed(x) && (i === 0 || !changed(items[i - 1]!))) starts.push(i) })
  return starts
}
export const rowChanged = (r: Row): boolean => r.kind === 'add' || r.kind === 'del'
export const splitChanged = (r: SplitRow): boolean => r.left?.kind === 'del' || r.right?.kind === 'add'

/** Which block comes next or before, from the one in view. -1 means none yet. Stops at the ends. */
export const stepChange = (current: number, delta: 1 | -1, total: number): number => {
  if (total <= 0) return -1
  if (current < 0) return delta === 1 ? 0 : total - 1
  return Math.min(total - 1, Math.max(0, current + delta))
}

export type DiffMode = 'unified' | 'split'
const KEY = 'repodeck-diff-mode'
export const parseMode = (v: unknown): DiffMode => (v === 'split' ? 'split' : 'unified')
export function loadMode(): DiffMode {
  try { return parseMode(localStorage.getItem(KEY)) } catch { return 'unified' }
}
export function saveMode(m: DiffMode): void {
  try { localStorage.setItem(KEY, m) } catch { /* it still applies for this session */ }
}

/** The text of one hunk as Git printed it, so the engine can check that it is still the same. */
export function hunkText(rows: Row[], hunk: number): string {
  const mark = (r: Row): string => (r.kind === 'add' ? '+' : r.kind === 'del' ? '-' : r.kind === 'ctx' ? ' ' : '')
  return rows.filter((r) => r.hunk === hunk).map((r) => (r.kind === 'hunk' || r.kind === 'note' ? r.text : mark(r) + r.text)).join('\n')
}

/** Lines of a hunk that are changes (the only ones that can be chosen). */
export const isChange = (r: Row): boolean => r.kind === 'add' || r.kind === 'del'

/** The chosen lines of one hunk, as numbers after its @@ line, in order. */
export function chosenIn(rows: Row[], hunk: number, picked: ReadonlySet<string>): number[] {
  return rows.filter((r) => r.hunk === hunk && isChange(r) && picked.has(pickKey(r))).map((r) => r.body)
}
export const pickKey = (r: Row): string => `${r.hunk}:${r.body}`
