import { useCallback, useEffect, useRef, useState } from 'react'
import { appendOutput, parseChunk, pollDelay, remember } from './console'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>

/** The console of one project: shows what Repodeck and the user's commands printed, and runs one command at a time. */
export function useConsole(path: string, open: boolean, ask: Ask, onFinished: () => void) {
  const [text, setText] = useState('')
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const [history, setHistory] = useState<string[]>([])
  const offset = useRef(0)
  const was = useRef(false)
  const alive = useRef(true)
  const finished = useRef(onFinished)
  finished.current = onFinished
  const gen = useRef(0)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  // another project, another console
  useEffect(() => { gen.current++; offset.current = 0; was.current = false; setText(''); setRunning(false); setError(''); setHistory([]) }, [path])

  const take = useCallback((raw: unknown, mine: number) => {
    if (!alive.current || mine !== gen.current) return
    const c = parseChunk(raw)
    if (c.offset < offset.current) { offset.current = 0; setText(c.text) } // the engine kept less than we had
    else if (c.text !== '') setText((old) => appendOutput(old, c.text))
    offset.current = c.offset
    setRunning(c.running)
    if (was.current && !c.running) finished.current()
    was.current = c.running
  }, [])

  const poll = useCallback(async (mine: number) => {
    try { take(await ask('git-output', { path, git: { offset: offset.current } }), mine); if (mine === gen.current) setError('') } catch (e) { if (alive.current && mine === gen.current) setError(e instanceof Error ? e.message : String(e)) }
  }, [ask, path, take])

  useEffect(() => {
    if (!open || path === '') return
    const mine = gen.current
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    const loop = async () => {
      await poll(mine)
      if (!stopped && alive.current) timer = setTimeout(() => void loop(), pollDelay(was.current))
    }
    void loop()
    return () => { stopped = true; if (timer) clearTimeout(timer) }
  }, [open, path, poll])

  const run = useCallback(async (command: string) => {
    const mine = gen.current
    setError('')
    setHistory((h) => remember(h, command))
    try { take(await ask('git-run', { path, git: { command, offset: offset.current } }), mine) } catch (e) { if (alive.current && mine === gen.current) setError(e instanceof Error ? e.message : String(e)) }
  }, [ask, path, take])

  const stop = useCallback(async () => {
    const mine = gen.current
    try { take(await ask('git-stop', { path, git: { offset: offset.current } }), mine) } catch (e) { if (alive.current && mine === gen.current) setError(e instanceof Error ? e.message : String(e)) }
  }, [ask, path, take])

  return { text, running, error, history, run, stop, clear: () => setText('') }
}
