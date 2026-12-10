import { describe, expect, it } from 'vitest'
import { matchesTaskFilter, matchesTaskSearch, taskActions } from './task-filters'

const task = { code: 'T-104', caseReference: 'DEMO-0001', title: 'Confirm the chapel booking' }

describe('task filters', () => {
  it('treats every status but completed as open', () => {
    expect(matchesTaskFilter({ status: 'ASSIGNED' }, 'open')).toBe(true)
    expect(matchesTaskFilter({ status: 'BLOCKED' }, 'open')).toBe(true)
    expect(matchesTaskFilter({ status: 'COMPLETED' }, 'open')).toBe(false)
    expect(matchesTaskFilter({ status: 'COMPLETED' }, 'all')).toBe(true)
  })

  it('matches a single status exactly', () => {
    expect(matchesTaskFilter({ status: 'IN_PROGRESS' }, 'IN_PROGRESS')).toBe(true)
    expect(matchesTaskFilter({ status: 'ASSIGNED' }, 'IN_PROGRESS')).toBe(false)
  })

  it('searches code, case reference and title, ignoring case', () => {
    expect(matchesTaskSearch(task, ' t-104 ')).toBe(true)
    expect(matchesTaskSearch(task, 'demo-0001')).toBe(true)
    expect(matchesTaskSearch(task, 'CHAPEL')).toBe(true)
    expect(matchesTaskSearch(task, 'hearse')).toBe(false)
    expect(matchesTaskSearch(task, '')).toBe(true)
  })
})

describe('task actions', () => {
  it('offers the next steps for each status', () => {
    expect(taskActions('ASSIGNED').map((action) => action.status)).toEqual(['IN_PROGRESS', 'COMPLETED', 'BLOCKED'])
    expect(taskActions('IN_PROGRESS').map((action) => action.status)).toEqual(['COMPLETED', 'BLOCKED'])
    expect(taskActions('BLOCKED').map((action) => action.status)).toEqual(['IN_PROGRESS', 'COMPLETED'])
  })

  it('offers nothing once a task is completed', () => {
    expect(taskActions('COMPLETED')).toEqual([])
  })
})
