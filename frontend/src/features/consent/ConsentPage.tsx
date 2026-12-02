import { useMutation, useQuery } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Callout } from '@/components/ui/Callout'
import { QueryState } from '@/components/ui/QueryState'
import { TextField } from '@/components/ui/TextField'
import { getErrorMessage } from '@/lib/api-error'
import { normaliseInternationalPhone } from '@/lib/phone'
import { confirmConsent, getInvite, getNotice, startVerification, type Choice } from './api'
import { ConsentChoices } from './ConsentChoices'
import './consent.css'

const LANGUAGES = [['en', 'English'], ['sn', 'Shona'], ['nd', 'Ndebele']] as const

/**
 * Anyone's own consent page (used from sign-up and from personal invitation links).
 * Nothing is stored until the person enters the code sent to their own number.
 */
export default function ConsentPage() {
  const [params] = useSearchParams()
  const inviteToken = params.get('invite') ?? undefined
  const [language, setLanguage] = useState<'en' | 'sn' | 'nd'>('en')
  const [step, setStep] = useState<'details' | 'code' | 'done'>('details')
  const [phone, setPhone] = useState('')
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [choices, setChoices] = useState<Choice[]>([])
  const [phoneError, setPhoneError] = useState<string>()
  const [agreed, setAgreed] = useState<string[]>([])

  const notice = useQuery({ queryKey: ['consent-notice', language], queryFn: ({ signal }) => getNotice(language, signal) })
  const invite = useQuery({ queryKey: ['consent-invite', inviteToken], queryFn: ({ signal }) => getInvite(inviteToken!, signal), enabled: Boolean(inviteToken), retry: false })
  const start = useMutation({ mutationFn: startVerification })
  const confirm = useMutation({ mutationFn: confirmConsent })

  const normalised = normaliseInternationalPhone(phone)

  function sendCode(event: FormEvent) {
    event.preventDefault()
    if (!normalised) { setPhoneError('Enter your own mobile number, with +country code if it is not a Zimbabwean number.'); return }
    setPhoneError(undefined)
    start.mutate(normalised, { onSuccess: () => setStep('code') })
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!normalised || !notice.data) return
    confirm.mutate(
      { phone: normalised, code: code.trim(), choices, noticeVersion: notice.data.version, name: name.trim() || undefined, language, inviteToken },
      { onSuccess: (result) => { setAgreed(result.agreed); setStep('done') } },
    )
  }

  if (inviteToken && invite.isError) {
    return (
      <main className="container status-page" id="main-content">
        <h1>This invitation link isn’t valid any more</h1>
        <p className="muted">It may have been used already or it has expired. Ask the person who sent it for a new one.</p>
      </main>
    )
  }

  return (
    <main className="container consent" id="main-content">
      <header className="page-head">
        <p className="eyebrow">Your privacy</p>
        <h1>Choose what you hear from Fidelity</h1>
        <p className="muted page-head__lead">Every box starts unticked. You can leave all of them unticked.</p>
        <div className="consent__languages" role="group" aria-label="Language">
          {LANGUAGES.map(([id, label]) => (
            <button key={id} type="button" className={`btn btn--sm ${language === id ? 'btn--primary' : 'btn--outline'}`} aria-pressed={language === id} onClick={() => setLanguage(id)}>{label}</button>
          ))}
        </div>
      </header>

      {notice.data ? (
        <section className="card panel consent__notice" aria-label="Privacy notice">
          <h2>{notice.data.title}</h2>
          {notice.data.translationPending && <Callout tone="info">This notice is not available in this language yet. The English version applies.</Callout>}
          {notice.data.body.split('\n\n').map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
        </section>
      ) : (
        <QueryState isPending={notice.isPending} error={notice.error} onRetry={() => void notice.refetch()} noun="the privacy notice" skeleton />
      )}

      {step === 'details' && (
        <form className="card panel" onSubmit={sendCode} noValidate>
          <h2>Your number</h2>
          <p className="muted">Use your own number. We send a code to it so we know it is yours. Nothing is saved before you enter that code.</p>
          <TextField label="Your name" tag="Optional" value={name} onChange={setName} autoComplete="name" />
          <TextField label="Your mobile number" type="tel" inputMode="tel" value={phone} onChange={setPhone} error={phoneError} autoComplete="tel" />
          <ConsentChoices value={choices} onChange={setChoices} />
          {start.error && <Callout tone="danger">{getErrorMessage(start.error)}</Callout>}
          <button className="btn btn--primary" type="submit" disabled={start.isPending || !notice.data}>{start.isPending ? 'Sending code…' : 'Send me a code'}</button>
        </form>
      )}

      {step === 'code' && (
        <form className="card panel" onSubmit={submit} noValidate>
          <h2>Enter the code</h2>
          <p className="muted">We sent a 6-digit code to {phone}. It is valid for 5 minutes.</p>
          <TextField label="6-digit code" value={code} onChange={setCode} inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus />
          {confirm.error && <Callout tone="danger">{getErrorMessage(confirm.error)}</Callout>}
          <button className="btn btn--primary" type="submit" disabled={confirm.isPending || code.trim().length !== 6}>
            {confirm.isPending ? 'Saving…' : choices.length === 0 ? 'Confirm: no marketing' : 'Confirm my choices'}
          </button>
          <p><button type="button" className="btn btn--link" onClick={() => { setStep('details'); confirm.reset() }}>Back</button></p>
        </form>
      )}

      {step === 'done' && (
        <section className="card panel" role="status">
          <h2>{agreed.length ? 'Thank you. Your choices are saved.' : 'Done. Nothing was saved and you will get no adverts.'}</h2>
          {agreed.length > 0 && (
            <>
              <p>You agreed to:</p>
              <ul>{agreed.map((line) => <li key={line}>{line}</li>)}</ul>
              <p className="muted">We sent you a copy. You can change or stop any time: reply STOP to any message, or use your privacy centre.</p>
            </>
          )}
        </section>
      )}
    </main>
  )
}
