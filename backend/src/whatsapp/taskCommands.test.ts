import assert from 'node:assert/strict'
import test from 'node:test'
import { parseFuneralTaskCommand } from './taskCommands'

test('parses supported task replies and preserves blocker notes', () => {
  assert.deepEqual(parseFuneralTaskCommand('START'), {
    status: 'IN_PROGRESS',
  })
  assert.deepEqual(parseFuneralTaskCommand('DONE'), {
    status: 'COMPLETED',
  })
  assert.deepEqual(parseFuneralTaskCommand('START FT-012345ABCDEF'), {
    code: 'FT-012345ABCDEF',
    status: 'IN_PROGRESS',
  })
  assert.deepEqual(parseFuneralTaskCommand('done ft-012345abcdef all set'), {
    code: 'FT-012345ABCDEF',
    status: 'COMPLETED',
    note: 'all set',
  })
  assert.deepEqual(parseFuneralTaskCommand('BLOCKED FT-012345ABCDEF vehicle is unavailable'), {
    code: 'FT-012345ABCDEF',
    status: 'BLOCKED',
    note: 'vehicle is unavailable',
  })
})

test('rejects malformed or incomplete task replies', () => {
  assert.deepEqual(parseFuneralTaskCommand('DONE FT-012345ABCDEF extra text'), {
    code: 'FT-012345ABCDEF',
    status: 'COMPLETED',
    note: 'extra text',
  })
  assert.equal(parseFuneralTaskCommand('BLOCKED FT-012345ABCDEF'), null)
  assert.equal(parseFuneralTaskCommand('DONE FT-1234'), null)
  assert.equal(parseFuneralTaskCommand('BLOCKED vehicle not ready'), null)
})
