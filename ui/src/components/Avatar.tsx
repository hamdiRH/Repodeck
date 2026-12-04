import { createContext, useContext, useEffect, useState } from 'react'

/** Gives pictures their address. Null means the engine is not connected, so only the initial is drawn. */
export const AvatarSource = createContext<((username: string) => string) | null>(null)

/**
 * The GitHub profile picture, with the coloured initial underneath: the initial shows while the picture loads,
 * when the user has no picture, or when GitHub cannot be reached.
 */
export function Avatar({ username, color, initial }: { username: string; color: string; initial: string }) {
  const source = useContext(AvatarSource)
  const url = source && username !== '' ? source(username) : ''
  const [failed, setFailed] = useState(false)
  useEffect(() => { setFailed(false) }, [url])
  return (
    <span className="avatar" aria-hidden="true" data-testid="avatar" data-picture={url !== '' && !failed ? 'on' : 'off'} style={color ? { background: color } : undefined}>
      <span>{initial}</span>
      {url !== '' && !failed && <img src={url} alt="" onError={() => setFailed(true)} />}
    </span>
  )
}
