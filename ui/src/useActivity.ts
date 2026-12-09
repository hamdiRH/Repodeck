import { useCallback, useEffect, useRef, useState } from 'react'
import { activityDelay, needOutput, parseActivity, type Entry } from './activity'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>

/** The activity log of one project. It asks the engine only while the drawer is open. `want` lists the commands whose text is shown. */
export function useActivity(path: string, open: boolean, want: number[], ask: Ask) {
  const [entries, setEntries] = useState<Entry[]>([])
  const [outputs, setOutputs] = useState<Record<number, string>>({})
  const [error, setError] = useState('')
  const seen = useRef<Record<number, number>>({})
  const wanted = useRef(want)
  wanted.current = want
  const alive = useRef(true)
  const gen = useRef(0)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => { gen.current++; seen.current = {}; setEntries([]); setOutputs({}); setError('') }, [path])

  const look = useCallback(async (mine: number): Promise<Entry[]> => {
    try {
      const list = parseActivity(await ask('git-query', { path, git: { op: 'activity' } }))
      if (!alive.current || mine !== gen.current) return list
      setEntries(list)
      setError('')
      for (const id of needOutput(wanted.current, list, seen.current)) {
        const e = list.find((x) => x.id === id)
        if (!e) continue
        const res = await ask('git-query', { path, git: { op: 'activity-output', entry: id } })
        if (!alive.current || mine !== gen.current) return list
        seen.current[id] = e.bytes
        setOutputs((o) => ({ ...o, [id]: typeof res.output === 'string' ? res.output : '' }))
      }
      return list
    } catch (e) {
      if (alive.current && mine === gen.current) setError(e instanceof Error ? e.message : String(e))
      return []
    }
  }, [ask, path])

  const wantKey = want.join(',')
  useEffect(() => {
    if (!open || path === '') return
    const mine = gen.current
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    const loop = async () => {
      const list = await look(mine)
      if (!stopped && alive.current) timer = setTimeout(() => void loop(), activityDelay(list))
    }
    void loop()
    return () => { stopped = true; if (timer) clearTimeout(timer) }
  }, [open, path, look, wantKey])

  const send = useCallback(async (op: string, entry = 0) => {
    const mine = gen.current
    try {
      const res = await ask('git-query', { path, git: { op, entry } })
      if (alive.current && mine === gen.current) setError('')
      await look(mine)
      return res
    } catch (e) {
      if (alive.current && mine === gen.current) setError(e instanceof Error ? e.message : String(e))
      return {}
    }
  }, [ask, path, look])

  const stop = useCallback((id: number) => send('activity-stop', id), [send])
  const clear = useCallback(async () => { seen.current = {}; setOutputs({}); await send('activity-clear') }, [send])
  const logText = useCallback(async (): Promise<string> => {
    const res = await send('activity-log')
    return typeof res.text === 'string' ? res.text : ''
  }, [send])
  return { entries, outputs, error, stop, clear, logText }
}
