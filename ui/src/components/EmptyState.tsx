import type { ReactNode } from 'react'
import { Ico } from './Ico'

/** An empty screen (board: States): an icon, what is missing, one sentence on what to do, and the button that does it. */
export function EmptyState({ icon, tone = 'neutral', title, body, testid, children }: { icon: string; tone?: 'neutral' | 'ok'; title: string; body: string; testid: string; children?: ReactNode }) {
  return (
    <div className="card empty" data-testid={testid}>
      <div className={`empty-ic ${tone}`} aria-hidden="true"><Ico name={icon} size={26} /></div>
      <h2>{title}</h2>
      <p className="muted">{body}</p>
      {children && <div className="row empty-actions">{children}</div>}
    </div>
  )
}
