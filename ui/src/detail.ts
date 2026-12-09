/** Helpers for the commit detail panel (Workspace v2): message parts, people, pull request number, and the file tree. */

import type { CommitFile } from './workspace'

export type Person = { name: string; email: string }

/** "Name <email>" as Git prints it. A bare name gets an empty address. */
export function parsePerson(text: string): Person {
  const m = /^(.*?)\s*<([^<>]*)>\s*$/.exec(text.trim())
  return m ? { name: m[1]!, email: m[2]! } : { name: text.trim(), email: '' }
}

export const samePerson = (a: Person, b: Person): boolean => a.name === b.name && a.email.toLowerCase() === b.email.toLowerCase()

/** The first line is the title. The rest is the body, without the "Co-authored-by" lines (the people are shown on their own). */
export function splitMessage(message: string): { title: string; body: string } {
  const lines = message.replace(/\r/g, '').split('\n')
  const title = (lines.shift() ?? '').trim()
  const kept = lines.filter((l) => !/^co-authored-by:/i.test(l.trim()))
  return { title, body: kept.join('\n').replace(/^\n+/, '').replace(/\s+$/, '').replace(/\n{3,}/g, '\n\n') }
}

/** The pull request a commit came from, read from its title: "Merge pull request #12 from ..." or "Fix it (#12)". 0 when there is none. */
export function prNumber(title: string): number {
  const m = /^Merge pull request #(\d{1,9})\b/.exec(title) ?? /\(#(\d{1,9})\)\s*$/.exec(title)
  return m ? Number(m[1]) : 0
}

export const prUrl = (github: string, n: number): string => (/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(github) && n > 0 ? `https://github.com/${github}/pull/${n}` : '')

export type FilesMode = 'path' | 'tree'
const KEY = 'repodeck-files-mode'
export const parseFilesMode = (v: unknown): FilesMode => (v === 'tree' ? 'tree' : 'path')
export function loadFilesMode(): FilesMode {
  try { return parseFilesMode(localStorage.getItem(KEY)) } catch { return 'path' }
}
export function saveFilesMode(m: FilesMode): void {
  try { localStorage.setItem(KEY, m) } catch { /* it still applies for this session */ }
}

export type TreeRow =
  | { kind: 'dir'; path: string; name: string; depth: number; count: number }
  | { kind: 'file'; file: CommitFile; name: string; depth: number }

/** Files grouped by folder: folders first, then files, each sorted by name. A folder in `folded` hides what is inside it. */
export function fileTree(files: CommitFile[], folded: ReadonlySet<string> = new Set()): TreeRow[] {
  type Node = { dirs: Map<string, Node>; files: CommitFile[]; count: number }
  const root: Node = { dirs: new Map(), files: [], count: 0 }
  for (const f of files) {
    const parts = f.path.split('/')
    let node = root
    node.count++
    for (const part of parts.slice(0, -1)) {
      if (!node.dirs.has(part)) node.dirs.set(part, { dirs: new Map(), files: [], count: 0 })
      node = node.dirs.get(part)!
      node.count++
    }
    node.files.push(f)
  }
  const rows: TreeRow[] = []
  const walk = (node: Node, prefix: string, depth: number) => {
    for (const name of [...node.dirs.keys()].sort((a, b) => a.localeCompare(b))) {
      const child = node.dirs.get(name)!
      const path = prefix + name
      rows.push({ kind: 'dir', path, name, depth, count: child.count })
      if (!folded.has(path)) walk(child, path + '/', depth + 1)
    }
    for (const f of [...node.files].sort((a, b) => a.path.localeCompare(b.path))) rows.push({ kind: 'file', file: f, name: f.path.slice(f.path.lastIndexOf('/') + 1), depth })
  }
  walk(root, '', 0)
  return rows
}
