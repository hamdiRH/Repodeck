import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { t } from '../i18n'
import { DRAWER_TABS, clampHeight, loadHeight, saveHeight, type DrawerTab } from '../drawer'

type Props = { tab: DrawerTab; onTab: (tab: DrawerTab) => void; children: ReactNode }

/** One drawer at the bottom of the workspace with the tabs Activity and Console. The panels above keep their own scrolling. */
export function BottomDrawer({ tab, onTab, children }: Props) {
  const [height, setHeight] = useState(() => clampHeight(loadHeight(), window.innerHeight))
  const start = useRef({ y: 0, h: 0 })
  const apply = (h: number, keep: boolean) => { const c = clampHeight(h, window.innerHeight); setHeight(c); if (keep) saveHeight(c) }
  useEffect(() => {
    const onResize = () => setHeight((h) => clampHeight(h, window.innerHeight))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  const onKey = (e: { key: string; preventDefault: () => void }) => {
    if (e.key === 'ArrowUp') { e.preventDefault(); apply(height + 24, true) }
    else if (e.key === 'ArrowDown') { e.preventDefault(); apply(height - 24, true) }
  }
  return (
    <div className="drawer" data-testid="drawer" data-tab={tab} style={{ height }}>
      <div className="drawer-grip" role="separator" aria-orientation="horizontal" aria-label={t('drawer.resize')} aria-valuenow={height} tabIndex={0} data-testid="drawer-grip" onKeyDown={onKey}
        onPointerDown={(e: { clientY: number; pointerId: number; currentTarget: { setPointerCapture: (id: number) => void } }) => { start.current = { y: e.clientY, h: height }; e.currentTarget.setPointerCapture(e.pointerId) }}
        onPointerMove={(e: { clientY: number; buttons: number }) => { if (e.buttons === 1) apply(start.current.h + (start.current.y - e.clientY), false) }}
        onPointerUp={() => saveHeight(height)} />
      <div className="drawer-tabs" role="tablist" aria-label={t('drawer.tabs')}>
        {DRAWER_TABS.map((k) => (
          <button key={k} type="button" role="tab" className={k === tab ? 'drawer-tab on' : 'drawer-tab'} aria-selected={k === tab} data-testid={`drawer-tab-${k}`} onClick={() => onTab(k)}>{t(k === 'activity' ? 'activity.button' : 'console.button')}</button>
        ))}
      </div>
      <div className="drawer-body" role="tabpanel">{children}</div>
    </div>
  )
}
