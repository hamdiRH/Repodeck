import { Mark } from './Mark'
import { parseBuildId } from '../buildId'

/** Title bar: mark, app title, then the Build ID chip right after the title (decision L-02). */
export function TitleBar({ buildId }: { buildId: string }) {
  const info = parseBuildId(buildId)
  return (
    <header className="titlebar">
      <Mark />
      <span className="titlebar-title" data-testid="app-title">Repodeck</span>
      <span className="chip mono" data-testid="build-id" title="Version · CI build number · commit">
        {info.buildId}
      </span>
      {info.staging && <span className="tag-staging" data-testid="staging-tag">staging</span>}
      <span className="spacer" />
      <span className="wincontrols" aria-hidden="true">
        <span>&#8212;</span>
        <span>&#9633;</span>
        <span>&#10005;</span>
      </span>
    </header>
  )
}
