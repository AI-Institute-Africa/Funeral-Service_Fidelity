import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Callout } from '@/components/ui/Callout'
import { TextField } from '@/components/ui/TextField'
import { useConfirmMfaEnrolment, useMfaVerify, useStartMfaEnrolment, type Role } from '@/features/auth'
import { getErrorMessage } from '@/lib/api-error'

type MfaStepProps = {
  challenge: string
  /** True the first time: the person has no authenticator yet and sets one up here. */
  enrol: boolean
  onBack: () => void
  onDone: (role: Role) => void
}

/** Second step of staff sign-in: an authenticator-app code, or a one-time recovery code. */
export function MfaStep({ challenge, enrol, onBack, onDone }: MfaStepProps) {
  return enrol ? <Enrol challenge={challenge} onBack={onBack} onDone={onDone} /> : <Verify challenge={challenge} onBack={onBack} onDone={onDone} />
}

function Verify({ challenge, onBack, onDone }: Omit<MfaStepProps, 'enrol'>) {
  const verify = useMfaVerify()
  const [code, setCode] = useState('')
  const [useRecovery, setUseRecovery] = useState(false)
  const [notice, setNotice] = useState('')
  const [pendingRole, setPendingRole] = useState<Role>()

  function submit(event: FormEvent) {
    event.preventDefault()
    const value = code.trim()
    if (!value) return
    verify.mutate(
      { challenge, ...(useRecovery ? { recoveryCode: value } : { code: value }) },
      {
        onSuccess: (result) => {
          if (result.recoveryCodesLeft !== undefined && result.recoveryCodesLeft <= 3) {
            setNotice(`You have ${result.recoveryCodesLeft} recovery codes left. Ask the system administrator to reset your two-step sign-in soon.`)
            setPendingRole(result.user.role)
          } else {
            onDone(result.user.role)
          }
        },
      },
    )
  }

  if (pendingRole) {
    return (
      <div className="auth-step">
        <h1 className="auth-step__title">Signed in</h1>
        <Callout tone="warning">{notice}</Callout>
        <button className="btn btn--primary" type="button" onClick={() => onDone(pendingRole)}>Continue</button>
      </div>
    )
  }

  return (
    <div className="auth-step">
      <h1 className="auth-step__title">{useRecovery ? 'Enter a recovery code' : 'Enter your authenticator code'}</h1>
      <p className="muted">
        {useRecovery
          ? 'Use one of the recovery codes you saved when you set up two-step sign-in. Each code works once.'
          : 'Open your authenticator app and type the 6-digit code for Fidelity Funeral Services.'}
      </p>
      <form onSubmit={submit} noValidate>
        <TextField
          label={useRecovery ? 'Recovery code' : '6-digit code'}
          value={code}
          onChange={setCode}
          inputMode={useRecovery ? 'text' : 'numeric'}
          autoComplete="one-time-code"
          autoFocus
          maxLength={useRecovery ? 12 : 6}
          error={verify.error ? getErrorMessage(verify.error) : undefined}
        />
        <button className="btn btn--primary" type="submit" disabled={verify.isPending || !code.trim()}>
          {verify.isPending ? 'Checking…' : 'Sign in'}
        </button>
      </form>
      <p className="auth-alt">
        <button className="btn btn--link" type="button" onClick={() => { setUseRecovery(!useRecovery); setCode(''); verify.reset() }}>
          {useRecovery ? 'Use my authenticator app instead' : 'I lost my phone: use a recovery code'}
        </button>
      </p>
      <p className="auth-alt">
        <button className="btn btn--link" type="button" onClick={onBack}>Back</button>
      </p>
    </div>
  )
}

function Enrol({ challenge, onBack, onDone }: Omit<MfaStepProps, 'enrol'>) {
  const start = useStartMfaEnrolment()
  const confirm = useConfirmMfaEnrolment()
  const [code, setCode] = useState('')
  const [saved, setSaved] = useState(false)
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    start.mutate(challenge)
  }, [challenge, start])

  const done = confirm.data

  // The recovery codes are shown once. Signing in is held until the person says they have saved them.
  if (done) {
    return (
      <div className="auth-step">
        <h1 className="auth-step__title">Save your recovery codes</h1>
        <Callout tone="warning">
          These 10 codes are the only way back in if you lose your phone. They are shown once and can’t be shown again. Keep them somewhere safe, not on the same phone.
        </Callout>
        <ul className="recovery-codes" aria-label="Recovery codes">
          {done.recoveryCodes.map((recoveryCode) => <li key={recoveryCode}><code>{recoveryCode}</code></li>)}
        </ul>
        <label className="check">
          <input type="checkbox" checked={saved} onChange={(event) => setSaved(event.target.checked)} /> I have saved these codes
        </label>
        <button className="btn btn--primary" type="button" disabled={!saved} onClick={() => onDone(done.user.role)}>Continue</button>
      </div>
    )
  }

  return (
    <div className="auth-step">
      <h1 className="auth-step__title">Set up two-step sign-in</h1>
      <p className="muted">Staff sign in with a code from an authenticator app (Google Authenticator, Microsoft Authenticator or similar).</p>
      {start.error && <Callout tone="danger">{getErrorMessage(start.error)}</Callout>}
      {start.data && (
        <>
          <ol className="auth-steps-list">
            <li>On your phone, open the authenticator app and add an account.</li>
            <li>
              Choose “enter a setup key” and type this key, or <a href={start.data.otpauthUrl}>open it in your authenticator app</a> if it is on this device.
              <p><code className="setup-key">{start.data.secret.match(/.{1,4}/g)?.join(' ')}</code></p>
            </li>
            <li>Type the 6-digit code the app shows.</li>
          </ol>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              if (code.trim()) confirm.mutate({ challenge, code: code.trim() })
            }}
            noValidate
          >
            <TextField
              label="6-digit code"
              value={code}
              onChange={setCode}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              error={confirm.error ? getErrorMessage(confirm.error) : undefined}
            />
            <button className="btn btn--primary" type="submit" disabled={confirm.isPending || code.trim().length !== 6}>
              {confirm.isPending ? 'Checking…' : 'Turn on two-step sign-in'}
            </button>
          </form>
        </>
      )}
      <p className="auth-alt">
        <button className="btn btn--link" type="button" onClick={onBack}>Back</button>
      </p>
    </div>
  )
}
