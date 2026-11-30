export type BuildInfo = { version: string; buildId: string; staging: boolean }

/** Splits a Build ID like "v0.2.0 · build 57 · a1b2c3d · staging" into what the title bar needs. */
export function parseBuildId(buildId: string): BuildInfo {
  const parts = buildId.split('·').map((p) => p.trim()).filter(Boolean)
  const version = (parts[0] ?? '').replace(/^v/, '')
  return { version, buildId: parts.join(' · '), staging: parts.includes('staging') }
}

export const FALLBACK = 'dev build'

/** Reads build.json written by the build. Later (S3-05) the engine API gives the same value. */
export async function loadBuildId(fetcher: typeof fetch = fetch): Promise<string> {
  try {
    const res = await fetcher('./build.json', { cache: 'no-store' })
    if (!res.ok) return FALLBACK
    const data = (await res.json()) as { buildId?: unknown }
    return typeof data.buildId === 'string' && data.buildId ? data.buildId : FALLBACK
  } catch {
    return FALLBACK
  }
}
