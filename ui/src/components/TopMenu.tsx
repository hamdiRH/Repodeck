import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Ico } from './Ico'

type Props = { testid: string; label: string; button: ReactNode; disabled?: boolean; children: (close: () => void) => ReactNode }

/** A button that opens a small list under it. Closes on Escape, on a click outside and after a choice. */
export function TopMenu({ testid, label, button, disabled, children }: Props) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => { if (box.current && e.target instanceof Node && !box.current.contains(e.target)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', key) }
  }, [open])
  return (
    <div className="top-menu" ref={box}>
      <button type="button" className="btn top-pick" data-testid={testid} aria-haspopup="listbox" aria-expanded={open} aria-label={label} disabled={disabled} onClick={() => setOpen((o) => !o)}>
        {button}
        <Ico name="caret" />
      </button>
      {open && <div className="top-pop card" data-testid={`${testid}-list`}>{children(() => setOpen(false))}</div>}
    </div>
  )
}
