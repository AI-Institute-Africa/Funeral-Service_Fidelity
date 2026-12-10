import type { CaseTaskRecord, CaseTaskStatus } from './cases-api'

export type TaskFilter = 'open' | 'ASSIGNED' | 'IN_PROGRESS' | 'BLOCKED' | 'COMPLETED' | 'all'

export const taskFilters: { id: TaskFilter; label: string }[] = [
  { id: 'open', label: 'Open' },
  { id: 'ASSIGNED', label: 'To start' },
  { id: 'IN_PROGRESS', label: 'In progress' },
  { id: 'BLOCKED', label: 'Needs help' },
  { id: 'COMPLETED', label: 'Completed' },
  { id: 'all', label: 'All' },
]

export function matchesTaskFilter(task: Pick<CaseTaskRecord, 'status'>, filter: TaskFilter): boolean {
  if (filter === 'all') return true
  if (filter === 'open') return task.status !== 'COMPLETED'
  return task.status === filter
}

/** Matches the task code, case reference or title, ignoring case. */
export function matchesTaskSearch(task: Pick<CaseTaskRecord, 'code' | 'caseReference' | 'title'>, search: string): boolean {
  const needle = search.trim().toLowerCase()
  return !needle || [task.code, task.caseReference, task.title].some((text) => (text ?? '').toLowerCase().includes(needle))
}

export type TaskAction = { status: Exclude<CaseTaskStatus, 'ASSIGNED'>; label: string; primary?: boolean }

/** The status changes offered for a task. A completed task cannot be reopened from here. */
export function taskActions(status: CaseTaskStatus): TaskAction[] {
  switch (status) {
    case 'ASSIGNED':
      return [{ status: 'IN_PROGRESS', label: 'Start', primary: true }, { status: 'COMPLETED', label: 'Mark done' }, { status: 'BLOCKED', label: 'Needs help' }]
    case 'IN_PROGRESS':
      return [{ status: 'COMPLETED', label: 'Mark done', primary: true }, { status: 'BLOCKED', label: 'Needs help' }]
    case 'BLOCKED':
      return [{ status: 'IN_PROGRESS', label: 'Resume', primary: true }, { status: 'COMPLETED', label: 'Mark done' }]
    default:
      return []
  }
}
