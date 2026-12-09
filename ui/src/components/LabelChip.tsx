import { t } from '../i18n'
import type { GraphLabel } from '../graph'

const Icon = ({ d, label, fill }: { d: string; label: string; fill?: boolean }) => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={label}><title>{label}</title><path d={d} /></svg>
)
const TICK = 'M4 12l5 5L20 6'
const COMPUTER = 'M3 5h18v11H3zM8 20h8M12 16v4'
const TAG = 'M3 12V4h8l10 10-8 8zM7.5 8.5h.01'
const GITHUB = 'M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.8c-2.8.6-3.4-1.2-3.4-1.2-.5-1.2-1.1-1.5-1.1-1.5-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.3 1.1 2.9.8.1-.7.4-1.1.6-1.3-2.2-.3-4.6-1.1-4.6-5 0-1.1.4-2 1-2.7-.1-.3-.4-1.3.1-2.7 0 0 .8-.3 2.8 1a9.6 9.6 0 0 1 5 0c1.9-1.3 2.8-1 2.8-1 .6 1.4.2 2.4.1 2.7.6.7 1 1.6 1 2.7 0 3.9-2.4 4.7-4.6 5 .4.3.7.9.7 1.8v2.7c0 .3.2.6.7.5A10 10 0 0 0 12 2z'

/** One label per branch or tag. The icons say where it lives: this computer, GitHub, or both; the tick says it is checked out. */
export function LabelChip({ label }: { label: GraphLabel }) {
  const cls = label.kind === 'tag' ? 'chip mono ref-tag' : label.current ? 'chip mono ref-head' : label.remote && !label.local ? 'chip mono ref-remote' : 'chip mono ref-branch'
  return (
    <span className={`${cls} label-chip`} data-testid="ws-chip" data-where={label.kind === 'tag' ? 'tag' : label.local && label.remote ? 'both' : label.local ? 'local' : 'remote'} title={label.name}>
      {label.current && <Icon d={TICK} label={t('ws.label.current')} />}
      {label.kind === 'tag' && <Icon d={TAG} label={t('ws.label.tag')} />}
      <span className="label-name">{label.name}</span>
      {label.local && <Icon d={COMPUTER} label={t('ws.label.local')} />}
      {label.remote && <Icon d={GITHUB} label={t('ws.label.remote')} fill />}
    </span>
  )
}
