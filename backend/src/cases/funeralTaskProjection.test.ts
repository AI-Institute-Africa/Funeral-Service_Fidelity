import assert from 'node:assert/strict'
import test from 'node:test'
import { toPublicFuneralTask } from './funeralTaskProjection'

test('customer task projection excludes internal instructions and progress notes', () => {
  const task = {
    id: 'task-id',
    code: 'FT-012345ABCDEF',
    title: 'Confirm transport',
    status: 'IN_PROGRESS' as const,
    dueAt: null,
    completedAt: null,
    updatedAt: new Date('2026-12-02T10:00:00.000Z'),
    description: 'Internal dispatch details',
    updates: [{ note: 'Driver phone number has changed.' }],
    assignedTo: { phoneNumber: '+263771234567' },
  }

  assert.deepEqual(toPublicFuneralTask(task), {
    id: 'task-id',
    code: 'FT-012345ABCDEF',
    title: 'Confirm transport',
    status: 'IN_PROGRESS',
    dueAt: null,
    completedAt: null,
    updatedAt: '2026-12-02T10:00:00.000Z',
  })
})
