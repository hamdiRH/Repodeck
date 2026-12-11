import type { Project } from './api/state'
import type { Ref, Stash, WorkView } from './workspace'

const has = (text: string, filter: string): boolean => text.toLowerCase().includes(filter.trim().toLowerCase())

/** Projects for the picker: only those that exist, in name order, narrowed by what was typed (name, GitHub name or folder). */
export function projectsFor(projects: Project[], filter: string): Project[] {
  return projects
    .filter((p) => !p.missing && (filter.trim() === '' || has(p.name, filter) || has(p.github, filter) || has(p.path, filter)))
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
}

/** Local branches for the picker, the current one first, narrowed by what was typed. */
export function branchesFor(refs: Ref[], filter: string): Ref[] {
  const local = refs.filter((r) => r.kind === 'local' && (filter.trim() === '' || has(r.name, filter)))
  return [...local.filter((r) => r.current), ...local.filter((r) => !r.current)]
}

/** The newest stash, the one Pop restores. */
export function popTarget(view: WorkView): Stash | null {
  return view.stashes[0] ?? null
}

export type TopCommand = { name: 'create' | 'stash' | 'pop'; n: number }
