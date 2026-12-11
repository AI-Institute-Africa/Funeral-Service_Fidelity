import { ApiError } from '@/lib/api-error'
import { env } from '@/lib/env'
import { get, patch, post } from '@/lib/http'
import { mockResponse } from '@/lib/mock'
import { cart } from '@/features/marketplace/cart'
import { demoPersonas } from './demo'
import { readSessionUser, writeSessionUser } from './session'
import type { MfaEnrolStart, MfaVerifyInput, OtpReceipt, ProfileUpdate, SignInInput, SignInResult, SignUpInput, User } from './types'
import { isMfaChallenge } from './types'

const MOCK_LATENCY_MS = 450

// The mock "server" is loaded lazily; a live build never fetches it.
const mockServer = () => import('./mock-store')

export async function requestOtp(phone: string): Promise<OtpReceipt> {
  if (env.useMock) {
    const server = await mockServer()
    server.requestOtp(phone)
    return mockResponse({
      expiresInSeconds: 300,
      whatsappDelivered: true,
      whatsappQueued: false,
    }, MOCK_LATENCY_MS)
  }
  return post<OtpReceipt>('/auth/otp', { phone }, { timeoutMs: 25_000 })
}

export async function signIn(input: SignInInput): Promise<SignInResult> {
  if (env.useMock) {
    const server = await mockServer()
    const user = server.signIn(input)
    writeSessionUser(user)
    return mockResponse(user, MOCK_LATENCY_MS)
  }
  const result = await post<SignInResult>('/auth/signin', input)
  if (!isMfaChallenge(result)) writeSessionUser(result)
  return result
}

/** Second step for staff: an authenticator code or a recovery code. The session starts only when this succeeds. */
export async function verifyMfa(input: MfaVerifyInput): Promise<{ user: User; recoveryCodesLeft?: number }> {
  const result = await post<{ user: User; recoveryCodesLeft?: number }>('/auth/mfa/verify', input)
  writeSessionUser(result.user)
  return result
}

export const startMfaEnrolment = (challenge: string) => post<MfaEnrolStart>('/auth/mfa/enrol/start', { challenge })

export async function confirmMfaEnrolment(input: { challenge: string; code: string }): Promise<{ user: User; recoveryCodes: string[] }> {
  const result = await post<{ user: User; recoveryCodes: string[] }>('/auth/mfa/enrol/confirm', input)
  writeSessionUser(result.user)
  return result
}

export async function signUp(input: SignUpInput): Promise<User> {
  if (env.useMock) {
    const server = await mockServer()
    const user = server.signUp(input)
    cart.clear()
    writeSessionUser(user)
    return mockResponse(user, MOCK_LATENCY_MS)
  }
  const user = await post<User>('/auth/signup', input)
  cart.clear()
  writeSessionUser(user)
  return user
}

export async function signOut(): Promise<void> {
  if (!env.useMock) {
    await post<void>('/auth/signout', undefined)
    cart.clear()
    writeSessionUser(null)
    return
  }
  cart.clear()
  writeSessionUser(null)
}

/** The signed-in user, or null when there is no session. A missing session is a normal answer, not an error. */
export async function getMe(signal?: AbortSignal): Promise<User | null> {
  if (env.useMock) return readSessionUser()
  try {
    const user = await get<User>('/me', { signal })
    if (user) {
      writeSessionUser(user)
    }
    return user
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      if (!signal?.aborted) writeSessionUser(null)
      return null
    }
    throw error
  }
}

export async function updateProfile(update: ProfileUpdate): Promise<User> {
  if (!env.useMock) return patch<User>('/me', update)
  const current = readSessionUser()
  if (!current) throw new ApiError(401, 'unauthenticated', 'Not signed in')
  const server = await mockServer()
  const user = server.updateProfile(current.id, update)
  writeSessionUser(user)
  return mockResponse(user, MOCK_LATENCY_MS)
}

/** Demo shortcut: skips the one-time code. Exists only in mock mode. */
export async function signInAsPersona(personaId: string): Promise<User> {
  const persona = demoPersonas.find((candidate) => candidate.user.id === personaId)
  if (!env.useMock || !persona) throw new ApiError(404, 'not_found', 'No such demo persona')
  writeSessionUser(persona.user)
  return mockResponse(persona.user, 350)
}
