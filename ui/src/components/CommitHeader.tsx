import { useEffect, useRef, useState } from 'react'
import { t, tn } from '../i18n'
import { initialOf, loginFromEmail, personColor } from '../graph'
import { parsePerson, prNumber, prUrl, samePerson, splitMessage, type Person } from '../detail'
import { shortHash, type CommitDetail } from '../workspace'
import { Avatar } from './Avatar'

type Ask = (action: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>
type Props = { info: CommitDetail; github: string; path: string; ask: Ask; onSelect: (hash: string) => void }
const stamp = (iso: string): string => iso.slice(0, 16).replace('T', ' ')

function Who({ who, label, date, testid }: { who: Person; label: string; date?: string; testid: string }) {
  const name = who.name || who.email
  return (
    <div className="who" data-testid={testid}>
      <Avatar username={loginFromEmail(who.email)} color={personColor(who.name + who.email)} initial={initialOf(name)} />
      <div className="who-text">
        <span><strong data-testid="who-name">{name}</strong> <span className="muted small">{label}</span></span>
        {date && <span className="muted small" title={date}>{stamp(date)}</span>}
      </div>
    </div>
  )
}

/** The top of the commit panel: title and message, pictures and names of the people, parents, and the pull request. */
export function CommitHeader({ info, github, path, ask, onSelect }: Props) {
  const { title, body } = splitMessage(info.message)
  const pr = prNumber(title)
  const link = prUrl(github, pr)
  const [copied, setCopied] = useState(false)
  const [problem, setProblem] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => { setCopied(false); setProblem(''); return () => { if (timer.current) clearTimeout(timer.current) } }, [info.hash])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(info.hash)
      setCopied(true)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), 2000)
    } catch {
      setProblem(t('commit.copy.failed'))
    }
  }
  const openPr = async () => {
    setProblem('')
    try { await ask('open', { path, app: 'pull', url: link }) } catch (e) { setProblem(t('pulls.open.failed', { reason: e instanceof Error ? e.message : String(e) })) }
  }
  const author = info.authorPerson.name !== '' || info.authorPerson.email !== '' ? info.authorPerson : parsePerson(info.author)
  const sameCommitter = samePerson(author, info.committer) && info.committedDate === info.date
  return (
    <div data-testid="ws-info" className="commit-head">
      <p className="ws-title" data-testid="ws-message">{title}</p>
      {body !== '' && <p className="ws-message muted" data-testid="ws-body">{body}</p>}
      <div className="row commit-meta">
        <code className="mono small" data-testid="commit-hash" title={info.hash}>{shortHash(info.hash)}</code>
        <button type="button" className="btn sm" data-testid="copy-hash" onClick={() => void copy()}>{t('commit.copy')}</button>
        {copied && <span className="ok small" role="status" data-testid="copied">{t('commit.copied')}</span>}
        {pr > 0 && (link !== ''
          ? <button type="button" className="chip-pr" data-testid="pr-chip" title={t('commit.pr.open', { n: pr })} onClick={() => void openPr()}>{t('commit.pr', { n: pr })}</button>
          : <span className="chip-pr" data-testid="pr-chip">{t('commit.pr', { n: pr })}</span>)}
      </div>
      {problem !== '' && <p className="bad small" role="alert" data-testid="commit-problem">{problem}</p>}
      <Who who={author} label={t('commit.authored')} date={info.date} testid="person-author" />
      {!sameCommitter && <Who who={info.committer} label={t('commit.committed')} date={info.committedDate} testid="person-committer" />}
      {info.coAuthors.map((p) => <Who key={p.email} who={p} label={t('commit.coauthored')} testid="person-co" />)}
      {info.parents.length > 0 && (
        <p className="small parents" data-testid="parents">
          <span className="muted">{tn('commit.parents', info.parents.length)}</span>{' '}
          {info.parents.map((h) => <button key={h} type="button" className="link-btn mono" data-testid="parent-link" aria-label={t('commit.parent.aria', { hash: shortHash(h) })} onClick={() => onSelect(h)}>{shortHash(h)}</button>)}
        </p>
      )}
    </div>
  )
}
