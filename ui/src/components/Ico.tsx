const PATHS: Record<string, string> = {
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  recover: 'M3 12a9 9 0 1 0 3-6.7M3 4v5h5M12 8v5l3 2',
  fetch: 'M21 12a9 9 0 1 1-3-6.7M21 4v5h-5',
  pull: 'M12 4v12m0 0-5-5m5 5 5-5M5 20h14',
  push: 'M12 20V8m0 0-5 5m5-5 5 5M5 4h14',
  branch: 'M6 3v12M18 9a3 3 0 1 0 0-.01M6 21a3 3 0 1 0 0-.01M18 12c0 4-12 2-12 6',
  stash: 'M3 7h18v4H3zM5 11v9h14v-9M10 15h4',
  pop: 'M3 7h18v4H3zM5 11v9h14v-9M12 18v-6m0 0-2.5 2.5M12 12l2.5 2.5',
  terminal: 'M4 5h16v14H4zM7 9l3 3-3 3M12 15h5',
  activity: 'M3 12h4l3-8 4 16 3-8h4',
  pr: 'M6 3a2 2 0 1 0 0 .01M6 21a2 2 0 1 0 0-.01M6 5v14M18 21a2 2 0 1 0 0-.01M18 19V9a4 4 0 0 0-4-4h-2m0 0 2.5-2.5M12 5l2.5 2.5',
  patch: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7',
  refresh: 'M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5',
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  caret: 'M6 9l6 6 6-6',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.6-7 8-7s8 3 8 7',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  check: 'M5 12l5 5 9-10',
  'wifi-off': 'M3 3l18 18M5 12.5a10 10 0 0 1 4-2.4M10 6.1A15 15 0 0 1 22 9M8.5 16a5 5 0 0 1 4.5-1.8M12 20h.01',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z',
}

/** A small line icon. It carries no text, so the button's own label stays what names it. */
export function Ico({ name, size = 18 }: { name: keyof typeof PATHS | string; size?: number }) {
  return (
    <svg className="ico" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name] ?? PATHS.caret} />
    </svg>
  )
}
