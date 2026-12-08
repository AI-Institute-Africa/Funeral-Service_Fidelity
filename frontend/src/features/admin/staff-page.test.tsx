import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Access } from '@/features/auth/access'
import StaffPage from './StaffPage'

const state = vi.hoisted(() => ({ access: undefined as unknown as Access, staff: [] as unknown[] }))

vi.mock('@/features/auth', async () => ({
  can: (await vi.importActual<typeof import('@/features/auth/access')>('@/features/auth/access')).can,
  useAccess: () => ({ access: state.access, isLoading: false }),
  useAuth: () => ({ user: { id: 'me' } }),
}))
vi.mock('./queries', () => ({
  useStaffAccounts: () => ({ data: state.staff, isPending: false, error: null, refetch: () => {} }),
  useCreateStaffAccount: () => ({ isPending: false, error: null }),
  useUpdateStaffAccount: () => ({ isPending: false, error: null }),
}))

const colleague = {
  id: 'other', firstName: 'Tariro', lastName: 'Moyo', name: 'Tariro Moyo', jobTitle: 'Driver',
  phoneNumber: '+263772222222', isActive: true, createdAt: '2026-01-01T00:00:00.000Z',
}

function render(letters: string, staff: unknown[]) {
  state.access = { assignments: [], permissions: [{ role: 'TEST', branchId: null, modules: { admin: letters } }] }
  state.staff = staff
  return renderToStaticMarkup(<StaffPage />)
}

describe('staff accounts page', () => {
  it('lets an account administrator add, edit and deactivate', () => {
    const page = render('VEA', [colleague])
    expect(page).toContain('Add staff member')
    expect(page).toContain('Edit details')
    expect(page).toContain('role="switch"')
    expect(render('VEA', [])).toContain('Add the first staff member')
  })

  it('is read-only for someone who may only view accounts', () => {
    const page = render('V', [colleague])
    expect(page).toContain('Tariro Moyo')
    expect(page).not.toContain('Add staff member')
    expect(page).not.toContain('Edit details')
    expect(page).not.toContain('role="switch"')
    expect(render('V', [])).not.toContain('Add the first staff member')
  })
})
