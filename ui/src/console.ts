import type { TextKey } from './i18n'
import type { WorkView } from './workspace'

/** The console, applying a patch file, and the Pull request button. */

export type Chunk = { text: string; offset: number; running: boolean }

export function parseChunk(raw: unknown): Chunk {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return { text: typeof r.text === 'string' ? r.text : '', offset: typeof r.offset === 'number' && r.offset >= 0 ? r.offset : 0, running: r.running === true }
}

/** The screen keeps the same amount of output as the engine, so a long build cannot slow the page down. */
export const KEEP = 200_000
export function appendOutput(old: string, add: string, limit = KEEP): string {
  const all = old + add
  return all.length > limit ? all.slice(all.length - limit) : all
}

/** How soon to ask again: quickly while a command runs, slowly while it is only showing what Repodeck did. */
export const pollDelay = (running: boolean): number => (running ? 400 : 1500)

/** Commands typed before, newest last, with no repeats in a row and no empty ones. */
export function remember(list: string[], command: string, max = 50): string[] {
  const c = command.trim()
  if (c === '') return list
  if (list[list.length - 1] === c) return list
  const next = [...list, c]
  return next.length > max ? next.slice(next.length - max) : next
}
/** Up and Down in the box: index -1 means "a new, empty command". */
export function stepHistory(list: string[], at: number, dir: 'up' | 'down'): { at: number; text: string } {
  if (list.length === 0) return { at: -1, text: '' }
  if (dir === 'up') {
    const i = at < 0 ? list.length - 1 : Math.max(0, at - 1)
    return { at: i, text: list[i]! }
  }
  if (at < 0) return { at: -1, text: '' }
  const i = at + 1
  return i >= list.length ? { at: -1, text: '' } : { at: i, text: list[i]! }
}

/** The command box accepts one line only; the engine refuses more. */
export const commandProblem = (command: string): TextKey | '' => {
  if (command.trim() === '') return 'console.empty'
  if (/[\r\n\0]/.test(command)) return 'console.oneline'
  return ''
}

/** Pull request opens the compare page of the current branch, which GitHub only has once it is published. */
export function prBlocker(view: WorkView): TextKey | '' {
  if (view.branch === '') return 'pr.block.detached'
  if (view.upstream === '') return 'pr.block.publish'
  return ''
}

export type PatchCheck = { kind: 'ok'; files: string[] } | { kind: 'problem'; reason: string }
export const MAX_PATCH = 10 * 1024 * 1024

export function parsePatchAnswer(raw: unknown): { files: string[]; message: string; problem: { title: string; help: string; details: string } | null } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const p = r.problem && typeof r.problem === 'object' ? (r.problem as Record<string, unknown>) : null
  const s = (v: unknown): string => (typeof v === 'string' ? v : '')
  return {
    files: Array.isArray(r.files) ? r.files.filter((f): f is string => typeof f === 'string') : [],
    message: s(r.message),
    problem: p ? { title: s(p.title), help: s(p.help), details: s(p.details) } : null,
  }
}

/** Why a patch file cannot even be sent; the engine checks the content. */
export function patchFileProblem(name: string, size: number): TextKey | '' {
  if (size === 0) return 'patch.empty'
  if (size > MAX_PATCH) return 'patch.big'
  if (name === '') return 'patch.empty'
  return ''
}

export function patchBlocker(view: WorkView): TextKey | '' {
  return view.operation !== '' ? 'patch.operation' : ''
}

/** Bytes to base64 in pieces, so a large patch does not overflow the call stack. */
export function toBase64(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(out)
}

/** Colour codes and other terminal control sequences are not shown: the console shows plain text. */
export function stripAnsi(s: string): string {
  return s
    .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, '') // links and titles
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '') // colours, cursor moves
    .replace(/\u001b[()][0-9A-Za-z]/g, '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '') // what is left of other control characters
}

export type Block = { command: string; output: string }

/** The console text as a conversation: each line that starts with "$ " is a command, what follows is its answer. */
export function parseBlocks(text: string): Block[] {
  const blocks: Block[] = []
  let cur: { command: string; lines: string[] } | null = null
  const close = () => { if (cur) blocks.push({ command: cur.command, output: cur.lines.join('\n').replace(/^\n+|\s+$/g, '') }) }
  for (const line of stripAnsi(text).replace(/\r\n?/g, '\n').split('\n')) {
    if (line.startsWith('$ ')) { close(); cur = { command: line.slice(2), lines: [] } }
    else { cur ??= { command: '', lines: [] }; cur.lines.push(line) }
  }
  close()
  return blocks.filter((b) => b.command !== '' || b.output !== '')
}
