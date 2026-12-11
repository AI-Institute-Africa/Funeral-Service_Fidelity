import { useQuery } from '@tanstack/react-query'
import { env } from '@/lib/env'
import { get } from '@/lib/http'
import { DEMO_ADMIN_ACCESS, DEMO_STAFF_ACCESS, NO_ACCESS, type Access } from './access'
import { PRIVATE_QUERY_ROOT } from './queries'
import { useAuth } from './useAuth'

/** The signed-in staff member's roles and what each allows. Customers never ask: they have no staff roles. */
export function useAccess(): { access: Access; isLoading: boolean } {
  const { user } = useAuth()
  const isStaff = user?.role === 'admin' || user?.role === 'staff'
  const query = useQuery({
    queryKey: [PRIVATE_QUERY_ROOT, 'access', user?.id ?? ''],
    queryFn: ({ signal }) => get<Access>('/admin/me/access', { signal }),
    enabled: !env.useMock && isStaff,
    staleTime: 60_000,
  })
  if (!isStaff) return { access: NO_ACCESS, isLoading: false }
  if (env.useMock) return { access: user?.role === 'admin' ? DEMO_ADMIN_ACCESS : user?.role === 'staff' ? DEMO_STAFF_ACCESS : NO_ACCESS, isLoading: false }
  return { access: query.data ?? NO_ACCESS, isLoading: query.isPending && isStaff }
}
