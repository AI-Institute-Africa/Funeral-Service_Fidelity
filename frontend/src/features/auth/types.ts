export type Role = 'customer' | 'staff' | 'provider' | 'admin'

export type Language = 'en' | 'sn' | 'nd'

export type User = {
  id: string
  name: string
  /** E.164, e.g. `+263771234567`. The sign-in identifier. */
  phone: string
  email?: string
  role: Role
  /** For `provider` users: the funeral service provider they work for. */
  providerId?: string
  language: Language
}

export type SignInInput = { phone: string; code: string }

/** Staff are not signed in by the one-time code alone: the server hands back a challenge for the second step. */
export type MfaChallenge = { mfaRequired: true; enrol: boolean; challenge: string }
export type SignInResult = User | MfaChallenge
export const isMfaChallenge = (result: SignInResult): result is MfaChallenge => 'mfaRequired' in result

export type MfaVerifyInput = { challenge: string; code?: string; recoveryCode?: string }
export type MfaEnrolStart = { secret: string; otpauthUrl: string }

export type SignUpInput = { name: string; phone: string; code: string; email?: string }

export type ProfileUpdate = { name: string; email?: string; language: Language }

export type OtpReceipt = { expiresInSeconds: number }
