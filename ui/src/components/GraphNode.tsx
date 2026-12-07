import { useContext, useEffect, useState } from 'react'
import { AvatarSource } from './Avatar'
import { colorOf, initialOf, loginFromEmail, nodeRadius, personColor } from '../graph'

type Props = { id: string; x: number; y: number; lanes: number; col: number; author: string; email: string; head: boolean }

/** The dot of a commit: the author's GitHub picture in a ring of the lane colour, or a coloured initial when there is no picture. */
export function GraphNode({ id, x, y, lanes, col, author, email, head }: Props) {
  const source = useContext(AvatarSource)
  const login = loginFromEmail(email)
  const url = source && login !== '' ? source(login) : ''
  const [failed, setFailed] = useState(false)
  useEffect(() => { setFailed(false) }, [url])
  const r = nodeRadius(lanes)
  const lane = colorOf(col)
  const clip = `clip-${id}`
  const showPicture = url !== '' && !failed
  return (
    <g data-testid="graph-node" data-picture={showPicture ? 'on' : 'off'}>
      <title>{author}</title>
      <clipPath id={clip}><circle cx={x} cy={y} r={r} /></clipPath>
      <circle cx={x} cy={y} r={r} fill={personColor(author + email)} />
      <text x={x} y={y + 4} textAnchor="middle" fontSize={r > 9 ? 11 : 9} fontWeight="600" fill="#fff" style={{ pointerEvents: 'none' }}>{initialOf(author)}</text>
      {showPicture && <image href={url} x={x - r} y={y - r} width={r * 2} height={r * 2} clipPath={`url(#${clip})`} preserveAspectRatio="xMidYMid slice" onError={() => setFailed(true)} />}
      <circle cx={x} cy={y} r={r} fill="none" stroke={lane} strokeWidth={head ? 3.5 : 2.5} />
    </g>
  )
}
