import { useEffect, useRef, useState } from 'react'
import type { NavItem } from '../nav'
import type { AppState } from '../api/state'
import type { UpdateState } from '../api/update'
import { t, tn } from '../i18n'
import type { ThemePref } from '../theme'
import { EDITORS, LANGS, RULES, TERMINALS, THEMES, needsCmderPath, needsEditorPath, projectsIn, updateLine, withFolder, withoutFolder } from '../settings'
import { PageHead } from './Page'
import { BrowseButton } from './BrowseDialog'
import { Ico } from './Ico'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
type Props = {
  item: NavItem
  connected: boolean
  state: AppState | null
  ask: Ask
  refresh: () => Promise<void>
  pref: ThemePref
  onPref: (p: ThemePref) => void
  update: UpdateState
  onCheck: () => void
  onApply: () => void
  /** Windows notices are paused (the list behind the bell still collects them). */
  noticesPaused: boolean
  onPauseNotices: (on: boolean) => void
}

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** Settings (board: Settings). Every change is saved at once; there is no Save button except for the Cmder folder. */
export function SettingsPage({ item, connected, state, ask, refresh, pref, onPref, update, onCheck, onApply, noticesPaused, onPauseNotices }: Props) {
  const [busy, setBusy] = useState('')
  const [editorChoosing, setEditorChoosing] = useState(false)
  const [problem, setProblem] = useState('')
  const [cmder, setCmder] = useState(state?.cmderPath ?? '')
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const [editorPath, setEditorPath] = useState(state?.editorPath ?? '')
  const savedEditorPath = state?.editorPath ?? ''
  useEffect(() => { setEditorPath(savedEditorPath) }, [savedEditorPath])
  const savedCmder = state?.cmderPath ?? ''
  useEffect(() => { setCmder(savedCmder) }, [savedCmder])

  /** One engine change, then the new state. A failure is shown and the old value stays. */
  const change = async (id: string, action: string, body: Record<string, unknown>) => {
    setBusy(id)
    setProblem('')
    try {
      await ask(action, body)
    } catch (e) {
      if (alive.current) setProblem(reason(e))
    }
    try { await refresh() } catch { /* the page then keeps showing the old value */ }
    if (alive.current) setBusy('')
  }

  if (!connected || !state) {
    return (
      <section className="page" aria-labelledby="page-title" data-testid="settings">
        <PageHead item={item} />
        <p className="muted" data-testid="settings-offline">{t('set.offline')}</p>
      </section>
    )
  }

  const terminal = state.terminal || 'auto'
  const counts = projectsIn(state.folders, state.projects)
  const line = updateLine(update)
  const lang = state.lang || 'en'

  return (
    <section className="page settings" aria-labelledby="page-title" data-testid="settings">
      <PageHead item={item} />
      {problem && <p className="bad" role="alert" data-testid="settings-error">{t('set.error', { reason: problem })}</p>}
      <div className="set-grid">
        <div className="set-col">
          <div className="card set-card">
            <h2 className="set-h">{t('set.general')}</h2>
            <div className="set-row">
              <div className="set-t"><div id="set-autostart-l">{t('set.autostart')}</div><div className="set-d">{t('set.autostart.d')}</div></div>
              <input type="checkbox" role="switch" className="sw" data-testid="set-autostart" aria-labelledby="set-autostart-l" checked={state.autostart} disabled={busy === 'autostart'}
                onChange={(e: { target: { checked: boolean } }) => void change('autostart', 'autostart', { all: e.target.checked })} />
            </div>
            <div className="set-row">
              <div className="set-t"><div id="set-tray-l">{t('set.tray')}</div><div className="set-d">{t(state.tray ? 'set.tray.d' : 'set.tray.none')}</div></div>
              <input type="checkbox" role="switch" className="sw" data-testid="set-tray" aria-labelledby="set-tray-l" checked={state.trayKeep} disabled={busy === 'tray' || !state.tray}
                onChange={(e: { target: { checked: boolean } }) => void change('tray', 'tray-keep', { all: e.target.checked })} />
            </div>
            <div className="set-row">
              <div className="set-t"><div id="set-notif-l">{t('set.notif')}</div><div className="set-d">{t('set.notif.d')}</div></div>
              <input type="checkbox" role="switch" className="sw" data-testid="set-notif" aria-labelledby="set-notif-l" checked={noticesPaused}
                onChange={(e: { target: { checked: boolean } }) => onPauseNotices(e.target.checked)} />
            </div>
            <div className="set-row">
              <div className="set-t"><div id="set-editor-l">{t('set.editor')}</div><div className="set-d">{t('set.editor.d')}</div></div>
              <select className="sel" data-testid="set-editor" aria-labelledby="set-editor-l" value={state.editor} disabled={busy === 'editor'}
                onChange={(e: { target: { value: string } }) => { const v = e.target.value; if (needsEditorPath(v) && editorPath.trim() === '') { setEditorChoosing(true); return } setEditorChoosing(false); void change('editor', 'editor-choice', { editor: v, editorPath: needsEditorPath(v) ? editorPath : '' }) }}>
                {EDITORS.map((x) => <option key={x.id} value={x.id}>{t(x.label)}</option>)}
              </select>
            </div>
            {(needsEditorPath(state.editor) || editorChoosing) && (
              <div className="set-row" data-testid="set-editor-row">
                <label className="set-t" htmlFor="set-editor-path">{t('set.editor.path')}</label>
                <input id="set-editor-path" className="grow set-input" data-testid="set-editor-path" value={editorPath} spellCheck={false} autoComplete="off"
                  onChange={(e: { target: { value: string } }) => setEditorPath(e.target.value)} />
                <button type="button" className="btn" data-testid="set-editor-save" disabled={busy === 'editor' || editorPath.trim() === '' || (state.editor === 'custom' && editorPath === savedEditorPath)}
                  onClick={() => { setEditorChoosing(false); void change('editor', 'editor-choice', { editor: 'custom', editorPath }) }}>{t('set.cmder.save')}</button>
              </div>
            )}
            <div className="set-row">
              <div className="set-t"><div id="set-term-l">{t('set.terminal')}</div><div className="set-d">{t('set.terminal.d')}</div></div>
              <select className="sel" data-testid="set-terminal" aria-labelledby="set-term-l" value={terminal} disabled={busy === 'terminal'}
                onChange={(e: { target: { value: string } }) => void change('terminal', 'terminal-choice', { terminal: e.target.value, cmderPath: needsCmderPath(e.target.value) ? cmder : '' })}>
                {TERMINALS.map((x) => <option key={x.id} value={x.id}>{t(x.label)}</option>)}
              </select>
            </div>
            {needsCmderPath(terminal) && (
              <div className="set-row" data-testid="set-cmder-row">
                <label className="set-t" htmlFor="set-cmder">{t('set.cmder')}</label>
                <input id="set-cmder" className="grow set-input" data-testid="set-cmder" value={cmder} spellCheck={false} autoComplete="off"
                  onChange={(e: { target: { value: string } }) => setCmder(e.target.value)} />
                <button type="button" className="btn" data-testid="set-cmder-save" disabled={busy === 'terminal' || cmder === savedCmder}
                  onClick={() => void change('terminal', 'terminal-choice', { terminal: 'cmder', cmderPath: cmder })}>{t('set.cmder.save')}</button>
              </div>
            )}
          </div>

          <div className="card set-card">
            <h2 className="set-h">{t('set.look')}</h2>
            <div className="set-row">
              <div className="set-t"><div id="set-theme-l">{t('set.theme')}</div></div>
              <div className="seg" role="group" aria-labelledby="set-theme-l">
                {THEMES.map((x) => <button key={x.id} type="button" className="btn" data-testid={`set-theme-${x.id}`} aria-pressed={pref === x.id} onClick={() => onPref(x.id)}>{t(x.label)}</button>)}
              </div>
            </div>
            <div className="set-row">
              <div className="set-t"><div id="set-lang-l">{t('set.lang')}</div><div className="set-d">{t('set.lang.d')}</div></div>
              <div className="seg" role="group" aria-labelledby="set-lang-l">
                {LANGS.map((x) => <button key={x.id} type="button" className="btn" data-testid={`set-lang-${x.id}`} aria-pressed={lang === x.id} disabled={!x.ready || busy === 'lang'}
                  onClick={() => void change('lang', 'lang', { lang: x.id })}>{x.label}</button>)}
              </div>
            </div>
          </div>

          <div className="card set-card">
            <h2 className="set-h">{t('set.updates')}</h2>
            <div className="set-row">
              <div className="set-t">
                <div data-testid="set-version">{t('set.version', { version: `v${state.version}${state.buildId ? ` · ${state.buildId}` : ''}` })}</div>
                <div className="set-d">{t('set.version.d', { channel: state.channel })}</div>
              </div>
              <button type="button" className="btn" data-testid="set-check" disabled={update.step === 'checking' || update.step === 'working'} onClick={onCheck}>{t('set.check')}</button>
            </div>
            <div className="set-row">
              <div className="set-t"><div id="set-auto-l">{t('set.auto')}</div><div className="set-d">{t('set.auto.d')}</div></div>
              <input type="checkbox" role="switch" className="sw" data-testid="set-auto" aria-labelledby="set-auto-l" checked={state.updateAuto} disabled={busy === 'auto'}
                onChange={(e: { target: { checked: boolean } }) => void change('auto', 'update-auto', { all: e.target.checked })} />
            </div>
            <div className="set-row">
              <div className={`set-t set-upd ${line.tone}`} role="status" data-testid="set-update-line" data-step={update.step}>{t(line.key, line.params)}</div>
              {line.canApply && <button type="button" className="btn-primary" data-testid="set-apply" onClick={onApply}>{t('update.apply')}</button>}
            </div>
          </div>
        </div>

        <div className="set-col">
          <div className="card set-card">
            <div className="set-headrow">
              <h2 className="set-h">{t('set.folders')}</h2>
              <BrowseButton mode="folder" start={state.folders[0] ?? ''} ask={ask} testid="set-folder-add" label={t('set.folders.add')} text={`+ ${t('set.folders.add')}`}
                disabled={busy === 'folders'} onPick={(p) => { const next = withFolder(state.folders, p); if (next) void change('folders', 'scan', { folders: next }) }} />
            </div>
            {state.folders.length === 0 && <p className="set-d" data-testid="set-folders-none">{t('set.folders.none')}</p>}
            <ul className="set-folders" data-testid="set-folders">
              {state.folders.map((f) => (
                <li key={f} className="set-row" data-testid="set-folder">
                  <div className="set-t"><div className="mono set-path">{f}</div><div className="set-d">{tn('set.folders.found', counts[f] ?? 0)}</div></div>
                  <button type="button" className="btn" data-testid="set-folder-remove" aria-label={t('set.folders.removeLabel', { path: f })} disabled={busy === 'folders'}
                    onClick={() => void change('folders', 'scan', { folders: withoutFolder(state.folders, f) })}>{t('set.folders.remove')}</button>
                </li>
              ))}
            </ul>
            {busy === 'folders' && <p className="muted" role="status">{t('set.folders.busy')}</p>}
            {state.folders.length > 0 && <p className="set-d">{t('set.folders.note')}</p>}
          </div>

          <div className="card set-card" data-testid="set-rules">
            <div className="set-headrow"><h2 className="set-h">{t('set.rules')}</h2><span className="pill ok">{t('set.rules.on')}</span></div>
            <p className="set-d">{t('set.rules.d')}</p>
            <ul className="set-rule-list">
              {RULES.map((k) => <li key={k} className="set-rule"><Ico name="lock" size={14} />{t(k)}</li>)}
            </ul>
          </div>
        </div>
      </div>
    </section>
  )
}
