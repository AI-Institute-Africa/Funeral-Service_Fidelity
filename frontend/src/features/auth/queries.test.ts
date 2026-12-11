import { QueryClient } from '@tanstack/react-query'
import { expect, it } from 'vitest'
import { meQueryKey, storeAuthenticatedUser } from './queries'
import type { User } from './types'

const user: User = {
  id: 'auth-race-test',
  name: 'Test Administrator',
  phone: '+263771234567',
  role: 'admin',
  language: 'en',
}

it('cancels a stale session check before storing a newly authenticated user', async () => {
  const queryClient = new QueryClient()
  let started = false
  let resolveStarted: () => void = () => undefined
  let aborted = false
  const startedPromise = new Promise<void>((resolve) => {
    resolveStarted = resolve
  })
  const pendingRequest = queryClient.fetchQuery({
    queryKey: meQueryKey,
    queryFn: ({ signal }) => {
      started = true
      resolveStarted()
      return new Promise<null>((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          aborted = true
          reject(new Error('Session check aborted'))
        }, { once: true })
      })
    },
  })
  void pendingRequest.catch(() => undefined)
  await startedPromise

  await storeAuthenticatedUser(queryClient, user)

  expect(started).toBe(true)
  expect(aborted).toBe(true)
  expect(queryClient.getQueryData(meQueryKey)).toEqual(user)
  queryClient.clear()
})
