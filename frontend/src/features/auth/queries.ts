import { queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { env } from '@/lib/env'
import { confirmMfaEnrolment, getMe, requestOtp, signIn, signInAsPersona, signOut, signUp, startMfaEnrolment, updateProfile, verifyMfa } from './api'
import { readSessionUser } from './session'
import { clearSignOutIntent } from './signout-intent'
import { isMfaChallenge, type User } from './types'

export const meQueryKey = ['me'] as const

/** Everything that belongs to the signed-in user lives under this root, so signing out can drop it in one call. */
export const PRIVATE_QUERY_ROOT = 'private'

const meQuery = queryOptions({
  queryKey: meQueryKey,
  queryFn: ({ signal }) => getMe(signal),
  // Mock mode reads the stored session synchronously so a reload doesn't flash a signed-out state.
  initialData: () => (env.useMock ? readSessionUser() : undefined),
})

export const useMe = () => useQuery(meQuery)

/** Forgets the user and everything fetched on their behalf. */
export function clearSession(queryClient: QueryClient) {
  queryClient.setQueryData(meQueryKey, null)
  queryClient.removeQueries({ queryKey: [PRIVATE_QUERY_ROOT] })
}

export async function storeAuthenticatedUser(queryClient: QueryClient, user: User): Promise<void> {
  await queryClient.cancelQueries({ queryKey: meQueryKey, exact: true })
  clearSignOutIntent()
  queryClient.removeQueries({ queryKey: [PRIVATE_QUERY_ROOT] })
  queryClient.setQueryData(meQueryKey, user)
}

function useStoreUser() {
  const queryClient = useQueryClient()
  return (user: User) => storeAuthenticatedUser(queryClient, user)
}

export const useRequestOtp = () => useMutation({ mutationFn: requestOtp })

export function useSignIn() {
  const storeUser = useStoreUser()
  // A staff challenge is not a session yet: nothing is stored until the second step succeeds.
  return useMutation({
    mutationFn: signIn,
    onSuccess: (result) => (isMfaChallenge(result) ? undefined : storeUser(result)),
  })
}

export function useMfaVerify() {
  const storeUser = useStoreUser()
  return useMutation({ mutationFn: verifyMfa, onSuccess: (result) => storeUser(result.user) })
}

export const useStartMfaEnrolment = () => useMutation({ mutationFn: startMfaEnrolment })

export function useConfirmMfaEnrolment() {
  const storeUser = useStoreUser()
  return useMutation({ mutationFn: confirmMfaEnrolment, onSuccess: (result) => storeUser(result.user) })
}

export function useSignUp() {
  const storeUser = useStoreUser()
  return useMutation({ mutationFn: signUp, onSuccess: storeUser })
}

export function useDemoSignIn() {
  const storeUser = useStoreUser()
  return useMutation({ mutationFn: signInAsPersona, onSuccess: storeUser })
}

export function useSignOut() {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: signOut, onSettled: () => clearSession(queryClient) })
}

export function useUpdateProfile() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: updateProfile,
    onSuccess: (user) => queryClient.setQueryData(meQueryKey, user),
  })
}
