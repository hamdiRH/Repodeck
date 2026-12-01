import { Mark } from './Mark'
import { parseBuildId } from '../buildId'
import { getAppWindow } from '../windowApi'

const run = (action: 'minimize' | 'toggleMaximize' | 'close') => {
  const w = getAppWindow()
  if (w) void w[action]()
}

/** Title bar: mark, app title, then the Build ID chip right after the title (decision L-02). */
export function TitleBar({ buildId }: { buildId: string }) {
  const info = parseBuildId(buildId)
  return (
    <header className="titlebar" data-tauri-drag-region>
      <Mark />
      <span className="titlebar-title" data-testid="app-title" data-tauri-drag-region>Repodeck</span>
      <span className="chip mono" data-testid="build-id" title="Version · CI build number · commit">
        {info.buildId}
      </span>
      {info.staging && <span className="tag-staging" data-testid="staging-tag">staging</span>}
      <span className="spacer" data-tauri-drag-region />
      <div className="wincontrols">
        <button type="button" aria-label="Minimize" data-testid="win-min" onClick={() => run('minimize')}>&#8212;</button>
        <button type="button" aria-label="Maximize or restore" data-testid="win-max" onClick={() => run('toggleMaximize')}>&#9633;</button>
        <button type="button" className="close" aria-label="Close" data-testid="win-close" onClick={() => run('close')}>&#10005;</button>
      </div>
    </header>
  )
}
