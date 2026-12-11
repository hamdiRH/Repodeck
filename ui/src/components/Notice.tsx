import { t } from '../i18n'
import type { Problem } from '../workspace'
import { ProblemDetails } from './ProblemDetails'

export type NoticeData = { tone: 'good' | 'warn' | 'bad'; text: string; problem: Problem | null }

/** The result of an action that was not in a window of its own (Undo, Discard, Recover). */
export function NoticeCard({ notice, onClose }: { notice: NoticeData | null; onClose: () => void }) {
  if (!notice) return null
  return (
    <div className="card ws-sync" role={notice.tone === 'bad' ? 'alert' : 'status'} data-testid="notice" data-tone={notice.tone}>
      {notice.text && <p className={notice.tone} data-testid="notice-text">{notice.text}</p>}
      {notice.problem && <ProblemText p={notice.problem} />}
      <button type="button" className="btn small" data-testid="notice-close" onClick={onClose}>{t('sync.dismiss')}</button>
    </div>
  )
}

export function ProblemText({ p }: { p: Problem }) {
  return (
    <div data-testid="problem">
      {p.title && <p className="bad"><strong>{p.title}</strong></p>}
      {p.help && <p className="muted small">{p.help}</p>}
      <ProblemDetails details={p.details} title={p.title} />
    </div>
  )
}
