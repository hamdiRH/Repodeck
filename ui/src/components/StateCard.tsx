import type { ReactNode } from 'react'

export type StateTone = 'bad' | 'warn' | 'info'
const MARK: Record<StateTone, string> = { bad: '!', warn: '!', info: 'i' }

/** The card of board "States": a round mark, a small caps kind, a title, one sentence of what it means and the buttons that fix it. */
export function StateCard({ tone, kind, title, text, actions, children, testid }: { tone: StateTone; kind: string; title: string; text: string; actions?: ReactNode; children?: ReactNode; testid: string }) {
  return (
    <div className={`state-card ${tone}`} role={tone === 'bad' ? 'alert' : 'status'} data-testid={testid}>
      <span className="state-mark" aria-hidden="true">{MARK[tone]}</span>
      <div className="state-body">
        <span className="state-kind">{kind}</span>
        <strong className="state-title">{title}</strong>
        <p className="muted">{text}</p>
        {actions && <div className="row state-actions">{actions}</div>}
        {children}
      </div>
    </div>
  )
}
