import { useEffect, useRef, useState } from 'react'
import { t } from '../i18n'
import { commandProblem, parseBlocks, stepHistory } from '../console'
import type { useConsole } from '../useConsole'

type Con = ReturnType<typeof useConsole>

/** A command line for the project folder (board: Workspace, Console). Repodeck's safety rules do not apply to what is typed here. */
export function ConsolePanel({ con, fill, onClose }: { con: Con; fill: { text: string; n: number }; onClose: () => void }) {
  const [command, setCommand] = useState(fill.text)
  const filled = useRef(fill.n)
  // "Open in Console" in the activity log puts a command in the box. It is never run for you.
  useEffect(() => { if (fill.n !== filled.current) { filled.current = fill.n; setCommand(fill.text); setAt(-1) } }, [fill])
  const [at, setAt] = useState(-1)
  const out = useRef<HTMLDivElement | null>(null)
  const blocks = parseBlocks(con.text)
  const stick = useRef(true)
  const why = commandProblem(command)
  useEffect(() => { const el = out.current; if (el && stick.current) el.scrollTop = el.scrollHeight }, [con.text])

  const send = () => {
    if (why !== '' || con.running) return
    void con.run(command)
    setCommand('')
    setAt(-1)
  }
  return (
    <section className="console" aria-label={t('console.title')} data-testid="console">
      <div className="row">
        <h2 className="grow" id="console-title">{t('console.title')}</h2>
        <button type="button" className="btn sm" data-testid="console-clear" onClick={con.clear}>{t('console.clear')}</button>
        <button type="button" className="btn sm" data-testid="console-close" onClick={onClose}>{t('console.close')}</button>
      </div>
      <p className="warn-bar small" role="note" data-testid="console-rules">{t('console.rules')}</p>
      <div className="console-out console-chat" tabIndex={0} role="log" aria-live="off" aria-label={t('console.output')} data-testid="console-output" ref={out}
        onScroll={() => { const el = out.current; if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24 }}>
        {blocks.length === 0 && <p className="muted small">{t('console.empty.out')}</p>}
        {blocks.map((b, i) => (
          <div className="console-turn" key={i} data-testid="console-turn">
            {b.command !== '' && <div className="console-cmd mono small" data-testid="console-cmd">{b.command}</div>}
            {b.output !== '' && <pre className="console-answer mono small" data-testid="console-answer">{b.output}</pre>}
          </div>
        ))}
      </div>
      {con.error && <p className="bad small" role="alert" data-testid="console-error">{t('console.failed', { reason: con.error })}</p>}
      <div className="row">
        <span className="mono muted" aria-hidden="true">{t('console.prompt')}</span>
        <input className="ws-input mono grow" data-testid="console-input" aria-label={t('console.input')} placeholder={t('console.placeholder')} value={command} autoComplete="off" spellCheck={false} disabled={con.running}
          onChange={(e: { target: { value: string } }) => { setCommand(e.target.value); setAt(-1) }}
          onKeyDown={(e: { key: string; preventDefault: () => void }) => {
            if (e.key === 'Enter') { e.preventDefault(); send() }
            else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const s = stepHistory(con.history, at, e.key === 'ArrowUp' ? 'up' : 'down'); setAt(s.at); setCommand(s.text) }
          }} />
        {con.running
          ? <button type="button" className="btn-danger" data-testid="console-stop" onClick={() => void con.stop()}>{t('console.stop')}</button>
          : <button type="button" className="btn-primary" data-testid="console-run" disabled={why !== ''} title={why ? t(why) : ''} onClick={send}>{t('console.run')}</button>}
      </div>
      {con.running && <small className="muted" role="status" data-testid="console-running">{t('console.running')}</small>}
    </section>
  )
}
