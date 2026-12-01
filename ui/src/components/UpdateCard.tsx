import type { UpdateState } from '../api/update'

/** Shows in the sidebar only when there is something to say. The click is the user's consent to download and restart. */
export function UpdateCard({ state, onApply }: { state: UpdateState; onApply: () => void }) {
  if (state.step !== 'available' && state.step !== 'working' && state.step !== 'error') return null
  return (
    <div className="update-card" data-testid="update-card" data-state={state.step} role="status">
      {state.step === 'available' && (
        <>
          <strong>Update available</strong>
          <span className="muted">Version {state.info.latest}. Repodeck closes and opens again.</span>
          <button type="button" className="btn-primary" data-testid="update-apply" onClick={onApply}>Update and restart</button>
        </>
      )}
      {state.step === 'working' && (
        <>
          <strong>{state.phase === 'downloading' ? 'Downloading update' : 'Restarting'}</strong>
          <span className="muted">{state.phase === 'downloading' ? `Version ${state.info.latest}. Checking the file.` : 'Repodeck will open again in a moment.'}</span>
        </>
      )}
      {state.step === 'error' && (
        <>
          <strong>Update did not work</strong>
          <span className="muted" data-testid="update-error">{state.message}</span>
          {state.info && <button type="button" className="btn-primary" data-testid="update-apply" onClick={onApply}>Try again</button>}
        </>
      )}
    </div>
  )
}
