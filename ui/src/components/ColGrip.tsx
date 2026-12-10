import { useRef } from 'react'
import { t, type TextKey } from '../i18n'

type Props = { id: string; label: TextKey; value: number; min: number; max: number; onStart: () => void; onDrag: (delta: number) => void; onKey: (delta: number) => void; onReset: () => void }

/** A handle on the right edge of a column title: drag, arrow keys, or double-click for the usual width. */
export function ColGrip({ id, label, value, min, max, onStart, onDrag, onKey, onReset }: Props) {
  const from = useRef<number | null>(null)
  return (
    <span
      className="col-grip"
      role="separator"
      aria-orientation="vertical"
      aria-label={t(label)}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      data-testid={`col-grip-${id}`}
      onPointerDown={(e: { clientX: number; pointerId: number; currentTarget: { setPointerCapture: (id: number) => void } }) => { from.current = e.clientX; onStart(); try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* no capture in some test environments */ } }}
      onPointerMove={(e: { clientX: number }) => { if (from.current !== null) onDrag(e.clientX - from.current) }}
      onPointerUp={() => { from.current = null }}
      onPointerCancel={() => { from.current = null }}
      onDoubleClick={onReset}
      onKeyDown={(e: { key: string; shiftKey: boolean; preventDefault: () => void }) => {
        const step = e.shiftKey ? 48 : 16
        if (e.key === 'ArrowLeft') { e.preventDefault(); onKey(-step) }
        else if (e.key === 'ArrowRight') { e.preventDefault(); onKey(step) }
        else if (e.key === 'Home' || e.key === 'Enter') { e.preventDefault(); onReset() }
      }}
    />
  )
}
