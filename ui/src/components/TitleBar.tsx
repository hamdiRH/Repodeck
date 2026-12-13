import type { ReactNode } from 'react'
import { Mark } from './Mark'
import { parseBuildId } from '../buildId'
import { t } from '../i18n'
import { getAppWindow } from '../windowApi'

const run = (action: 'minimize' | 'toggleMaximize' | 'close') => {
  const w = getAppWindow()
  if (w) void w[action]()
}

/** Title bar: mark, app title, then the Build ID chip right after the title (decision L-02). */
export function TitleBar({ buildId, bell }: { buildId: string; bell?: ReactNode }) {
  const info = parseBuildId(buildId)
  return (
    <header className="titlebar" data-tauri-drag-region>
      <Mark />
      <span className="titlebar-title" data-testid="app-title" data-tauri-drag-region>{t('app.name')}</span>
      <span className="chip mono" data-testid="build-id" title={t('buildId.title')}>
        {info.buildId}
      </span>
      {info.staging && <span className="tag-staging" data-testid="staging-tag">{t('tag.staging')}</span>}
      <span className="spacer" data-tauri-drag-region />
      {bell}
      <div className="wincontrols">
        <button type="button" aria-label={t('window.minimize')} data-testid="win-min" onClick={() => run('minimize')}>&#8212;</button>
        <button type="button" aria-label={t('window.maximize')} data-testid="win-max" onClick={() => run('toggleMaximize')}>&#9633;</button>
        <button type="button" className="close" aria-label={t('window.close')} data-testid="win-close" onClick={() => run('close')}>&#10005;</button>
      </div>
    </header>
  )
}
