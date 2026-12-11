import { useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { Callout } from '@/components/ui/Callout'
import { TextField } from '@/components/ui/TextField'
import { paths } from '@/config/routes'
import {
  normalisePhone,
  safeNextPath,
  useAuth,
  isMfaChallenge,
  useDemoSignIn,
  useRequestOtp,
  useSignIn,
  type MfaChallenge,
  type Role,
} from '@/features/auth'
import { ApiError, getErrorMessage } from '@/lib/api-error'
import { env } from '@/lib/env'
import { DemoPersonas } from './DemoPersonas'
import { MfaStep } from './MfaStep'
import { OtpVerify } from './OtpVerify'
import './account.css'

type AuthMethod = 'phone' | 'email' | 'sms'

export default function LoginPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { user } = useAuth()
  // Only people who arrive already signed in are bounced onward; signing in here navigates explicitly.
  const [arrivedSignedIn] = useState(user)

  const [authMethod, setAuthMethod] = useState<AuthMethod>('phone')
  const [phone, setPhone] = useState(params.get('phone') ?? '')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [phoneError, setPhoneError] = useState<string>()
  const [emailError, setEmailError] = useState<string>()
  const [step, setStep] = useState<'phone' | 'code'>('phone')
  const [mfa, setMfa] = useState<MfaChallenge | null>(null)

  const requestOtp = useRequestOtp()
  const signIn = useSignIn()
  const demoSignIn = useDemoSignIn()

  const nextParam = params.get('next')
  const destinationFor = (role: Role) => {
    const fallback = role === 'customer' ? paths.account : paths.provider
    const next = nextParam ? safeNextPath(nextParam, fallback) : fallback
    const isAccountPath = next === paths.account || next.startsWith(`${paths.account}/`)
    const isWalletPath = next === paths.accountChemaWallet || next.startsWith(`${paths.accountChemaWallet}/`)
    const isPortalPath = next === paths.provider || next.startsWith(`${paths.provider}/`)

    if (role === 'customer' && isPortalPath) return fallback
    if (role === 'provider' && isAccountPath) return fallback
    if ((role === 'staff' || role === 'admin') && isAccountPath && !isWalletPath) return fallback
    return next
  }

  if (arrivedSignedIn) return <Navigate to={destinationFor(arrivedSignedIn.role)} replace />

  const normalised = normalisePhone(phone)

  const handlePhoneSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!normalised) {
      setPhoneError('Enter a Zimbabwean mobile number, for example 077 123 4567.')
      return
    }
    setPhoneError(undefined)
    requestOtp.mutate(normalised, { onSuccess: () => setStep('code') })
  }

  const handleSmsSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!normalised) {
      setPhoneError('Enter a Zimbabwean mobile number, for example 077 123 4567.')
      return
    }
    setPhoneError(undefined)
    // SMS OTP flow — same mechanism, different label
    requestOtp.mutate(normalised, { onSuccess: () => setStep('code') })
  }

  const handleEmailSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setEmailError('Email and password sign-in is not connected. Use your registered mobile number; Fidelity staff and administrators must complete MFA.')
  }

  const handleCode = (code: string) => {
    if (!normalised) return
    signIn.mutate({ phone: normalised, code }, {
      onSuccess: (result) => (isMfaChallenge(result) ? setMfa(result) : navigate(destinationFor(result.role))),
    })
  }

  const noAccount = signIn.error instanceof ApiError && signIn.error.code === 'account_not_found'

  if (mfa) {
    return (
      <MfaStep
        challenge={mfa.challenge}
        enrol={mfa.enrol}
        onBack={() => { setMfa(null); signIn.reset(); setStep('phone') }}
        onDone={(role) => navigate(destinationFor(role))}
      />
    )
  }

  if ((authMethod === 'phone' || authMethod === 'sms') && step === 'code' && normalised) {
    return (
      <>
        <OtpVerify
          phone={normalised}
          onSubmit={handleCode}
          onResend={() => requestOtp.mutate(normalised)}
          onBack={() => {
            signIn.reset()
            setStep('phone')
          }}
          isSubmitting={signIn.isPending}
          error={signIn.error}
        />
        {noAccount && (
          <p className="auth-alt">
            <Link to={`${paths.signup}?phone=${encodeURIComponent(normalised)}`}>Create an account with this number</Link>
          </p>
        )}
      </>
    )
  }

  return (
    <div className="auth-step">
      <div>
        <p className="eyebrow">Welcome back</p>
        <h1 className="auth-step__title">Sign in to your account</h1>
      </div>
      <p className="muted">
        Customers go to My Account. Fidelity staff and administrators use the staff portal; staff accounts are issued by Fidelity and require multi-factor authentication. Funeral providers use their provider portal.
      </p>

      {env.demoMode && (
        <Callout tone="info">
          Public demo: all records are sample data stored only in this browser. Do not enter real personal or policy information.
        </Callout>
      )}

      {env.demoMode && (
        <DemoPersonas
          disabled={demoSignIn.isPending}
          pendingId={demoSignIn.isPending ? demoSignIn.variables : undefined}
          onPick={(persona) =>
            demoSignIn.mutate(persona.user.id, { onSuccess: (signedIn) => navigate(destinationFor(signedIn.role)) })
          }
        />
      )}

      {/* Auth method tabs */}
      <div style={{ display: 'flex', gap: '0.5rem', borderBottom: '2px solid #e5e7eb', marginBottom: '1.25rem' }}>
        {([
          { id: 'phone' as AuthMethod, label: '📲 WhatsApp OTP' },
          { id: 'sms' as AuthMethod, label: '📱 SMS OTP' },
          { id: 'email' as AuthMethod, label: '📧 Email & Password' },
        ] as const).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => { setAuthMethod(tab.id); setStep('phone'); setEmailError(undefined) }}
            style={{
              padding: '0.5rem 0.75rem',
              marginBottom: '-2px',
              background: 'none',
              border: 'none',
              borderBottom: authMethod === tab.id ? '2px solid #b91c1c' : '2px solid transparent',
              color: authMethod === tab.id ? '#b91c1c' : '#6b7280',
              fontWeight: authMethod === tab.id ? 700 : 400,
              cursor: 'pointer',
              fontSize: '0.875rem',
              whiteSpace: 'nowrap',
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {(authMethod === 'phone') && (
        <>
          <p className="muted">{env.useMock ? 'Demo mode: no WhatsApp message is sent. A local demo code will be displayed next.' : "We'll send a one-time code via WhatsApp. No password to remember."}</p>
          <form className="stack" onSubmit={handlePhoneSubmit} noValidate>
            <TextField
              label="Mobile number"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="077 123 4567"
              value={phone}
              onChange={setPhone}
              error={phoneError}
            />
            {requestOtp.error && (
              <Callout tone="danger" role="alert">
                {getErrorMessage(requestOtp.error)}
              </Callout>
            )}
            <button type="submit" className="btn btn--primary btn--lg w-full" disabled={requestOtp.isPending}>
              {requestOtp.isPending ? 'Opening demo sign-in…' : env.useMock ? 'Continue with demo code' : '📲 Send WhatsApp Code'}
            </button>
          </form>
        </>
      )}

      {(authMethod === 'sms') && (
        <>
          <p className="muted">{env.useMock ? 'Demo mode: no SMS is sent. A local demo code will be displayed next.' : "We'll send a one-time code via SMS to your mobile number."}</p>
          <form className="stack" onSubmit={handleSmsSubmit} noValidate>
            <TextField
              label="Mobile number"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="077 123 4567"
              value={phone}
              onChange={setPhone}
              error={phoneError}
            />
            {requestOtp.error && (
              <Callout tone="danger" role="alert">
                {getErrorMessage(requestOtp.error)}
              </Callout>
            )}
            <button type="submit" className="btn btn--primary btn--lg w-full" disabled={requestOtp.isPending}>
              {requestOtp.isPending ? 'Opening demo sign-in…' : env.useMock ? 'Continue with demo code' : '📱 Send SMS Code'}
            </button>
          </form>
        </>
      )}

      {authMethod === 'email' && (
        <>
          <p className="muted">Sign in with your email address and password.</p>
          <form className="stack" onSubmit={handleEmailSubmit} noValidate>
            <TextField
              label="Email address"
              type="email"
              autoComplete="email"
              placeholder="you@email.com"
              value={email}
              onChange={setEmail}
              error={emailError}
            />
            <TextField
              label="Password"
              type="password"
              autoComplete="current-password"
              placeholder="Your password"
              value={password}
              onChange={setPassword}
            />
            {emailError && (
              <Callout tone="danger" role="alert">
                {emailError}
              </Callout>
            )}
            <button type="submit" className="btn btn--primary btn--lg w-full">
              📧 Sign in with Email
            </button>
          </form>
        </>
      )}

      <p className="auth-alt">
        New here? <Link to={paths.signup}>Create an account</Link>
      </p>

      {env.demoSignInUrl && (
        <div className="stack">
          {env.hostedDemo && (
            <Callout tone="info">
              Public demo: this site holds made-up records only. Do not enter real personal or policy information.
            </Callout>
          )}
          <a className="btn btn--outline btn--lg w-full" href={`${env.demoSignInUrl}/client`}>
            Skip sign-in as client (demo)
          </a>
          <a className="btn btn--outline btn--lg w-full" href={env.demoSignInUrl}>
            Skip sign-in as staff (demo)
          </a>
          <p className="auth-alt">
            <a href={`${env.demoSignInUrl}/users`}>Choose a demo role instead</a>
          </p>
        </div>
      )}

      {env.useMock && !env.demoMode && (
        <DemoPersonas
          disabled={demoSignIn.isPending}
          pendingId={demoSignIn.isPending ? demoSignIn.variables : undefined}
          onPick={(persona) =>
            demoSignIn.mutate(persona.user.id, { onSuccess: (signedIn) => navigate(destinationFor(signedIn.role)) })
          }
        />
      )}
    </div>
  )
}
