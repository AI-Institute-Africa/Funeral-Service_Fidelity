import type { FuneralTaskRecord } from './funeralTaskService'

export function toPublicFuneralTask(task: Pick<
  FuneralTaskRecord,
  'id' | 'code' | 'title' | 'status' | 'dueAt' | 'completedAt' | 'updatedAt'
>) {
  return {
    id: task.id,
    code: task.code,
    title: task.title,
    status: task.status,
    dueAt: task.dueAt?.toISOString() ?? null,
    completedAt: task.completedAt?.toISOString() ?? null,
    updatedAt: task.updatedAt.toISOString(),
  }
}
