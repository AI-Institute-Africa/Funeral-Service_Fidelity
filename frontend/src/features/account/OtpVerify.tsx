import { useEffect, useState } from 'react'
import { Callout } from '@/components/ui/Callout'
import { formatPhone } from '@/features/auth'
import { DEMO_OTP } from '@/features/auth/demo'
import { env } from '@/lib/env'
import { getErrorMessage } from '@/lib/api-error'
import { OtpInput } from './OtpInput'

const RESEND_SECONDS = 30

type OtpVerifyProps = {
  /** E.164 number the code was sent to. */
  phone: string
  /** Receives the full code; failures are shown from `error`. */
  onSubmit: (code: string) => void
  onResend: () => void
  onBack: () => void
  isSubmitting: boolean
  error: unknown
}

/** The "enter the code we texted you" step shared by sign-in and sign-up. */
export function OtpVerify({ phone, onSubmit, onResend, onBack, isSubmitting, error }: OtpVerifyProps) {
  const [code, setCode] = useState('')
  const [secondsLeft, setSecondsLeft] = useState(RESEND_SECONDS)

  useEffect(() => {
    if (secondsLeft <= 0) return
    const timer = window.setTimeout(() => setSecondsLeft((seconds) => seconds - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [secondsLeft])

  // Auto-populate OTP when received via SMS (Web OTP API) or copied from WhatsApp on the same device.
  useEffect(() => {
    if (isSubmitting) return
    const controller = new AbortController()

    if ('OTPCredential' in window && navigator.credentials?.get) {
      ;(navigator.credentials.get as (options: unknown) => Promise<{ code?: string } | null>)({
        otp: { transport: ['sms'] },
        signal: controller.signal,
      })
        .then((otp) => {
          const received = otp?.code?.replace(/\D/g, '').slice(0, 6)
          if (received && received.length === 6) {
            setCode(received)
            onSubmit(received)
          }
        })
        .catch(() => {})
    }

    const tryClipboardOtp = async () => {
      try {
        if (!navigator.clipboard?.readText) return
        const text = await navigator.clipboard.readText()
        const match = text.match(/\b(\d{6})\b/)
        if (match?.[1] && !code) {
          setCode(match[1])
          onSubmit(match[1])
        }
      } catch {
        // Clipboard permission not granted; ignore silently
      }
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') void tryClipboardOtp()
    }
    window.addEventListener('focus', tryClipboardOtp)
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      controller.abort()
      window.removeEventListener('focus', tryClipboardOtp)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [isSubmitting, onSubmit, code])

  // A wrong code clears the boxes so the next attempt starts fresh.
  const [seenError, setSeenError] = useState(error)
  if (error !== seenError) {
    setSeenError(error)
    if (error) setCode('')
  }

  const handleResend = () => {
    setCode('')
    setSecondsLeft(RESEND_SECONDS)
    onResend()
  }

  return (
    <div className="auth-step">
      <h1 className="auth-step__title">Enter your code</h1>
      {env.useMock ? (
        <Callout tone="info" role="status">
          Demo mode: no SMS or WhatsApp message is sent. Use code <strong>{DEMO_OTP}</strong> for <strong>{formatPhone(phone)}</strong>.
        </Callout>
      ) : (
        <p className="muted">
          We sent a 6-digit code via WhatsApp &amp; SMS to <strong>{formatPhone(phone)}</strong>. If received on this device, it will auto-fill.
        </p>
      )}

      <OtpInput value={code} onChange={setCode} onComplete={onSubmit} disabled={isSubmitting} invalid={Boolean(error)} />

      <div aria-live="polite">
        {isSubmitting && <p className="muted">Checking your code…</p>}
        {error != null && !isSubmitting && (
          <Callout tone="danger" role="alert">
            {getErrorMessage(error)}
          </Callout>
        )}
      </div>

      <div className="auth-step__links">
        <button type="button" className="link-button" onClick={onBack} disabled={isSubmitting}>
          Change number
        </button>
        {secondsLeft > 0 ? (
          <span className="muted">Resend code in {secondsLeft}s</span>
        ) : (
          <button type="button" className="link-button" onClick={handleResend} disabled={isSubmitting}>
            Resend code
          </button>
        )}
      </div>
    </div>
  )
}
