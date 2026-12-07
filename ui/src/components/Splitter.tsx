import { useRef } from 'react'
import { t, type TextKey } from '../i18n'

type Props = { side: 'left' | 'right'; value: number; min: number; max: number; label: TextKey; onStart: () => void; onDrag: (delta: number) => void; onKey: (delta: number) => void; onReset: () => void }

/** A thin handle between two panels: drag it, use the arrow keys, or double-click to go back to the usual width. */
export function Splitter({ side, value, min, max, label, onStart, onDrag, onKey, onReset }: Props) {
  const from = useRef<number | null>(null)
  return (
    <div
      className="splitter"
      role="separator"
      aria-orientation="vertical"
      aria-label={t(label)}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      data-testid={`splitter-${side}`}
      title={t('panels.hint', { min })}
      onPointerDown={(e: { clientX: number; pointerId: number; currentTarget: { setPointerCapture: (id: number) => void } }) => { from.current = e.clientX; onStart(); try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* no capture in some test environments */ } }}
      onPointerMove={(e: { clientX: number }) => { if (from.current !== null) onDrag(e.clientX - from.current) }}
      onPointerUp={() => { from.current = null }}
      onPointerCancel={() => { from.current = null }}
      onDoubleClick={onReset}
      onKeyDown={(e: { key: string; shiftKey: boolean; preventDefault: () => void }) => {
        const step = e.shiftKey ? 48 : 16
        if (e.key === 'ArrowLeft') { e.preventDefault(); onKey(side === 'left' ? -step : step) }
        else if (e.key === 'ArrowRight') { e.preventDefault(); onKey(side === 'left' ? step : -step) }
        else if (e.key === 'Home' || e.key === 'Enter') { e.preventDefault(); onReset() }
      }}
    >
      <i aria-hidden="true" />
    </div>
  )
}
