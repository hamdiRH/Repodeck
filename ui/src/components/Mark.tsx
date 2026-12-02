/** The Repodeck mark: an R drawn as a Git branch. */
export function Mark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <path d="M18 50V14H35a9.5 9.5 0 0 1 0 19H18M29 33L45 50" fill="none" stroke="var(--link)" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** The logo wordmark is a picture of letters, not translated text. */
export const WORDMARK = ['repo', 'deck'] as const
