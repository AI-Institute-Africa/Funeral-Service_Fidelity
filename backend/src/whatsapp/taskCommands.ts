import type { FuneralTaskRecord } from '../cases/funeralTaskService'

export type FuneralTaskCommand = {
  code?: string
  status: 'IN_PROGRESS' | 'COMPLETED' | 'BLOCKED'
  note?: string
}

export function parseFuneralTaskCommand(text: string): FuneralTaskCommand | null {
  const normalised = text.trim()
  const match = normalised.match(/^(START|DONE|BLOCKED)\s+(FT-[A-F0-9]{12})(?:\s+([\s\S]{1,500}))?$/i)
  const simpleMatch = normalised.match(/^(START|DONE)$/i)
  if (!match && !simpleMatch) return null

  const action = (match?.[1] ?? simpleMatch?.[1] ?? '').toUpperCase()
  const note = match?.[3]?.trim()
  if (action === 'BLOCKED' && !note) return null
  return {
    ...(match ? { code: match[2].toUpperCase() } : {}),
    status: action === 'START' ? 'IN_PROGRESS' : action === 'DONE' ? 'COMPLETED' : 'BLOCKED',
    ...(note ? { note } : {}),
  }
}

export function formatFuneralTaskAssignment(task: FuneralTaskRecord): string {
  const due = task.dueAt ? `\nDue: ${task.dueAt.toLocaleString('en-GB')}` : ''
  const description = task.description ? `\nDetails: ${task.description}` : ''
  return [
    `Fidelity task assigned · ${task.case.reference}`,
    `${task.code}: ${task.title}`,
    `Priority: ${task.priority.toLowerCase()}`,
    `${description}${due}`,
    '',
    `Reply START ${task.code} to begin.`,
    `Reply DONE ${task.code} when finished.`,
    `Reply BLOCKED ${task.code} followed by a short reason if you need help.`,
    'If this is your only open task, you can reply START or DONE without the code.',
    'You can also update this task from the staff portal.',
  ].filter(Boolean).join('\n')
}

export function formatFuneralTaskGroupUpdate(task: FuneralTaskRecord): string {
  const status = task.status.replaceAll('_', ' ').toLowerCase()
  return `Fidelity update for ${task.case.reference}: ${task.title} is now ${status}.`
}

export function formatFuneralTaskReply(task: FuneralTaskRecord): string {
  const status = task.status.replaceAll('_', ' ').toLowerCase()
  return `${task.code} for ${task.case.reference} is now ${status}. Thank you.`
}
