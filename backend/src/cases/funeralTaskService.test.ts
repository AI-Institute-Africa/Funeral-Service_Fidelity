import assert from 'node:assert/strict'
import test from 'node:test'
import { assertFuneralTaskUpdateAllowed, FuneralTaskError, requireUnambiguousWhatsAppTask } from './funeralTaskService'

test('a bare WhatsApp task reply resolves only when the staff member has exactly one open task', () => {
  const task = { id: 'task-1', code: 'FT-012345ABCDEF', title: 'Confirm hearse' }
  assert.equal(requireUnambiguousWhatsAppTask([task]), task)
  assert.throws(
    () => requireUnambiguousWhatsAppTask([task, { ...task, id: 'task-2', code: 'FT-FEDCBA654321', title: 'Collect documents' }]),
    (error: unknown) => error instanceof FuneralTaskError && error.code === 'task_reference_required',
  )
})

test('only the assigned staff member can update a staff task', () => {
  assert.throws(
    () => assertFuneralTaskUpdateAllowed({
      assignedToUserId: 'staff-1',
      actorUserId: 'staff-2',
      currentStatus: 'ASSIGNED',
      nextStatus: 'IN_PROGRESS',
      source: 'PROFILE',
    }),
    (error: unknown) => error instanceof FuneralTaskError && error.statusCode === 403,
  )
})

test('staff cannot reopen completed tasks and must explain blockers', () => {
  assert.throws(
    () => assertFuneralTaskUpdateAllowed({
      assignedToUserId: 'staff-1',
      actorUserId: 'staff-1',
      currentStatus: 'COMPLETED',
      nextStatus: 'IN_PROGRESS',
      source: 'PROFILE',
    }),
    (error: unknown) => error instanceof FuneralTaskError && error.statusCode === 409,
  )
  assert.throws(
    () => assertFuneralTaskUpdateAllowed({
      assignedToUserId: 'staff-1',
      actorUserId: 'staff-1',
      currentStatus: 'IN_PROGRESS',
      nextStatus: 'BLOCKED',
      source: 'WHATSAPP',
    }),
    (error: unknown) => error instanceof FuneralTaskError && error.statusCode === 422,
  )
})
