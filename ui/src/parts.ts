/** Committing only some changes of a file: what was chosen in the diff, and what is sent with the commit. */
export type Pick = { body: string; lines: number[] } // lines [] means the whole hunk
export type FileParts = { picks: Pick[]; total: number } // total: changed lines in the file when it was chosen from
export type PartsMap = Record<string, FileParts>

/** Same comparison the engine makes: spaces at the end of a line do not count. */
const norm = (s: string): string => s.split('\n').map((l) => l.replace(/[ \t\r]+$/, '')).join('\n')
export const sameBody = (a: string, b: string): boolean => norm(a) === norm(b)

/** Changed lines (+ or -) of one hunk text. */
export const changeCount = (body: string): number => body.split('\n').slice(1).filter((l) => l.startsWith('+') || l.startsWith('-')).length

export const chosenCount = (fp: FileParts): number => fp.picks.reduce((n, p) => n + (p.lines.length > 0 ? p.lines.length : changeCount(p.body)), 0)

export const pickOf = (map: PartsMap, file: string, body: string): Pick | undefined => map[file]?.picks.find((p) => sameBody(p.body, body))

/** Adds a hunk, or some of its lines. Lines of the same hunk are joined; choosing the whole hunk wins. */
export function addPick(map: PartsMap, file: string, body: string, lines: number[], total: number): PartsMap {
  const old = map[file]?.picks ?? []
  const had = old.find((p) => sameBody(p.body, body))
  const joined = had === undefined ? lines : had.lines.length === 0 || lines.length === 0 ? [] : [...new Set([...had.lines, ...lines])].sort((a, b) => a - b)
  const picks = had === undefined ? [...old, { body, lines: [...lines] }] : old.map((p) => (p === had ? { body: p.body, lines: joined } : p))
  return { ...map, [file]: { picks, total } }
}

export function removePick(map: PartsMap, file: string, body: string): PartsMap {
  const fp = map[file]
  if (!fp) return map
  const picks = fp.picks.filter((p) => !sameBody(p.body, body))
  if (picks.length === 0) return clearFile(map, file)
  return { ...map, [file]: { picks, total: fp.total } }
}

export function clearFile(map: PartsMap, file: string): PartsMap {
  if (!(file in map)) return map
  const { [file]: _gone, ...rest } = map
  return rest
}

/** After the diff of a file was read again: forget chosen hunks that are no longer there, and refresh the total. */
export function prune(map: PartsMap, file: string, hunks: string[], total: number): PartsMap {
  const fp = map[file]
  if (!fp) return map
  const picks = fp.picks.filter((p) => hunks.some((h) => sameBody(h, p.body)))
  if (picks.length === 0) return clearFile(map, file)
  if (picks.length === fp.picks.length && fp.total === total) return map
  return { ...map, [file]: { picks, total } }
}

/** What goes into the commit request: only files that are ticked. */
export function toParts(map: PartsMap, ticked: string[]): { file: string; hunks: Pick[] }[] {
  return ticked.filter((f) => map[f] && map[f]!.picks.length > 0).map((f) => ({ file: f, hunks: map[f]!.picks.map((p) => ({ body: p.body, lines: p.lines })) }))
}

/** The engine says the file changed after the parts were chosen. */
export const isStale = (text: string): boolean => /changed since it was shown|no longer fits/i.test(text)
