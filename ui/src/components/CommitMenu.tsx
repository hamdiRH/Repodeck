import { useEffect, useRef, useState } from 'react'
import { t } from '../i18n'
import { clampPosition, menuFor, nextIndex, type MenuId } from '../commitmenu'
import { shortHash, type Commit, type Problem, type WorkView } from '../workspace'
import { writeGit, type Outcome } from '../recover'
import { nameProblem } from '../branches'
import { ConfirmDialog } from './ConfirmDialog'
import { NameDialog } from './NameDialog'
import { toNotice } from './ToolButtons'
import type { NoticeData } from './Notice'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
export type MenuState = { commit: Commit; x: number; y: number }
type Props = { menu: MenuState | null; view: WorkView; path: string; github: string; ask: Ask; onClose: () => void; onChanged: () => void; onNotice: (n: NoticeData) => void }
type Step = { id: MenuId; commit: Commit }

const SIZE = { w: 280, h: 330 }
const failText = (o: Outcome): string => (o.ok ? '' : o.problem ? [o.problem.title, o.problem.help].filter((x: string) => x !== '').join(' ') : o.reason)

/** The right-click menu of a commit and the questions that follow from it. */
export function CommitMenu({ menu, view, path, github, ask, onClose, onChanged, onNotice }: Props) {
  const [step, setStep] = useState<Step | null>(null)
  useEffect(() => { setStep(null) }, [path])
  const done = (o: Outcome) => { onNotice(toNotice(o)); onChanged(); setStep(null) }
  const git = (action: 'git-do' | 'git-branch', body: Record<string, unknown>) => writeGit(ask, action, path, view, body)
  const note = (text: string, tone: 'good' | 'bad') => onNotice({ tone, text, problem: null as Problem | null })
  const choose = async (id: MenuId, c: Commit) => {
    onClose()
    if (id === 'copy-hash' || id === 'copy-message') {
      try { await navigator.clipboard.writeText(id === 'copy-hash' ? c.hash : c.subject); note(t(id === 'copy-hash' ? 'cmenu.copied.hash' : 'cmenu.copied.message'), 'good') } catch { note(t('cmenu.copy.failed'), 'bad') }
    } else if (id === 'open-github') {
      try { await ask('open', { path, app: 'commit', id: c.hash }) } catch (e) { note(t('cmenu.open.failed', { reason: e instanceof Error ? e.message : String(e) }), 'bad') }
    } else setStep({ id, commit: c })
  }
  const sid = step ? shortHash(step.commit.hash) : ''
  return (
    <>
      {menu && <Popup key={`${menu.commit.hash}:${menu.x}:${menu.y}`} menu={menu} view={view} github={github} onChoose={(id) => void choose(id, menu.commit)} onClose={onClose} />}
      {step && (step.id === 'create-branch' || step.id === 'tag') && (
        <NameDialog
          title={t(step.id === 'tag' ? 'cmenu.tag.title' : 'cmenu.branch.title', { id: sid })}
          body={t(step.id === 'tag' ? 'cmenu.tag.body' : 'cmenu.branch.body')}
          label={t(step.id === 'tag' ? 'cmenu.tag.name' : 'branch.name')}
          go={t(step.id === 'tag' ? 'cmenu.tag.go' : 'cmenu.branch.go')}
          problem={(n) => step.id === 'tag' ? (nameProblem(n, []) || (view.refs.some((r) => r.kind === 'tag' && r.name === n) ? 'tag.name.exists' : '')) : nameProblem(n, view.refs.filter((r) => r.kind === 'local').map((r) => r.name))}
          onGo={(n) => step.id === 'tag' ? git('git-do', { op: 'tag', hash: step.commit.hash, name: n }) : git('git-branch', { op: 'create', ref: step.commit.hash, name: n })}
          onDone={done}
          onClose={() => setStep(null)}
        />
      )}
      {step && step.id !== 'create-branch' && step.id !== 'tag' && (
        <ConfirmDialog
          title={t(`cmenu.${step.id}.title` as 'cmenu.revert.title', { id: sid, branch: view.branch })}
          body={t(`cmenu.${step.id}.body` as 'cmenu.revert.body', { id: sid, branch: view.branch })}
          confirm={t(`cmenu.${step.id}.go` as 'cmenu.revert.go')}
          cancel={t('branch.cancel')}
          failed={(r) => t('branch.failed', { reason: r })}
          onConfirm={async () => {
            const h = step.commit.hash
            const o = step.id === 'checkout' ? await git('git-branch', { op: 'checkout', ref: h })
              : step.id === 'cherry-pick' || step.id === 'revert' ? await git('git-do', { op: step.id, hash: h })
              : await git('git-do', { op: 'reset', hash: h, mode: step.id === 'reset-soft' ? 'soft' : 'keep' })
            if (!o.ok) throw new Error(failText(o))
            onNotice(toNotice(o))
            onChanged()
          }}
          onClose={() => setStep(null)}
        />
      )}
    </>
  )
}

function Popup({ menu, view, github, onChoose, onClose }: { menu: MenuState; view: WorkView; github: string; onChoose: (id: MenuId) => void; onClose: () => void }) {
  const items = menuFor(menu.commit, view, github)
  const box = useRef<HTMLDivElement | null>(null)
  const [pos, setPos] = useState(() => clampPosition(menu.x, menu.y, SIZE.w, SIZE.h, window.innerWidth, window.innerHeight))
  const [at, setAt] = useState(() => nextIndex(items, -1, 1))
  const opener = useRef<Element | null>(typeof document === 'undefined' ? null : document.activeElement)
  useEffect(() => {
    const r = box.current?.getBoundingClientRect()
    if (r) setPos(clampPosition(menu.x, menu.y, r.width, r.height, window.innerWidth, window.innerHeight))
  }, [menu.x, menu.y])
  useEffect(() => { box.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus() }, [at])
  const close = () => { onClose(); if (opener.current instanceof HTMLElement) opener.current.focus() }
  useEffect(() => {
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) onClose() }
    const gone = () => onClose()
    document.addEventListener('mousedown', away, true)
    document.addEventListener('scroll', gone, true)
    window.addEventListener('resize', gone)
    window.addEventListener('blur', gone)
    return () => {
      document.removeEventListener('mousedown', away, true)
      document.removeEventListener('scroll', gone, true)
      window.removeEventListener('resize', gone)
      window.removeEventListener('blur', gone)
    }
  }, [onClose])
  const key = (e: { key: string; preventDefault: () => void }) => {
    if (e.key === 'Escape') { e.preventDefault(); close() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setAt(nextIndex(items, at, 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(nextIndex(items, at, -1)) }
    else if (e.key === 'Home') { e.preventDefault(); setAt(nextIndex(items, -1, 1)) }
    else if (e.key === 'End') { e.preventDefault(); setAt(nextIndex(items, 0, -1)) }
    else if (e.key === 'Tab') close()
    else if ((e.key === 'Enter' || e.key === ' ') && at >= 0 && items[at]!.blocked === '') { e.preventDefault(); onChoose(items[at]!.id) }
  }
  return (
    <div ref={box} className="cmenu" role="menu" aria-label={t('cmenu.title', { id: shortHash(menu.commit.hash) })} data-testid="commit-menu" style={{ left: pos.left, top: pos.top }} onKeyDown={key}>
      {items.map((it, i) => (
        <div key={it.id}>
          {i > 0 && it.group !== items[i - 1]!.group && <hr className="cmenu-sep" role="separator" />}
          <button type="button" role="menuitem" className="cmenu-item" data-testid={`cm-${it.id}`} tabIndex={i === at ? 0 : -1}
            aria-disabled={it.blocked !== '' || undefined} title={it.blocked !== '' ? t(it.blocked) : undefined}
            onMouseEnter={() => { if (it.blocked === '') setAt(i) }}
            onClick={() => { if (it.blocked === '') onChoose(it.id) }}>{t(`cmenu.${it.id}` as 'cmenu.tag', { id: '' })}</button>
        </div>
      ))}
    </div>
  )
}
