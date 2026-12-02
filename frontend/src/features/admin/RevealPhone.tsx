import { useEffect, useState, type FormEvent } from 'react'
import { getErrorMessage } from '@/lib/api-error'
import { formatPhone } from '@/lib/phone'
import { revealPhone, type RevealEntity } from './access-api'

const SHOW_FOR_MS = 30_000
export const MIN_REASON_LENGTH = 10

/**
 * A masked phone number with a "Reveal" control. Revealing asks for a reason, which the server records before it
 * returns the number. The number is shown for 30 seconds and then hidden again.
 */
export function RevealPhone({ entity, id, masked }: { entity: RevealEntity; id: string; masked: string }) {
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const [value, setValue] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!value) return
    const timer = globalThis.setTimeout(() => setValue(undefined), SHOW_FOR_MS)
    return () => globalThis.clearTimeout(timer)
  }, [value])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (reason.trim().length < MIN_REASON_LENGTH) {
      setError(`Give a reason of at least ${MIN_REASON_LENGTH} characters.`)
      return
    }
    setBusy(true)
    setError('')
    try {
      const result = await revealPhone(entity, id, reason.trim())
      setValue(result.value)
      setAsking(false)
      setReason('')
    } catch (caught) {
      setError(getErrorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  if (value) {
    return (
      <span className="reveal-phone">
        <a href={`tel:${value.replace(/\s+/g, '')}`}>{formatPhone(value)}</a>
        <button type="button" className="btn btn--sm btn--outline" onClick={() => setValue(undefined)}>Hide</button>
      </span>
    )
  }

  return (
    <span className="reveal-phone">
      <span aria-label="Hidden phone number">{masked || 'Hidden'}</span>
      {!asking && <button type="button" className="btn btn--sm btn--outline" onClick={() => setAsking(true)}>Reveal</button>}
      {asking && (
        <form className="reveal-phone__form" onSubmit={(event) => void submit(event)}>
          <label className="visually-hidden" htmlFor={`reveal-${id}`}>Why do you need this number?</label>
          <input id={`reveal-${id}`} className="input" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Why do you need this number?" autoFocus />
          <button type="submit" className="btn btn--sm btn--primary" disabled={busy}>{busy ? 'Checking…' : 'Show number'}</button>
          <button type="button" className="btn btn--sm btn--outline" onClick={() => { setAsking(false); setError('') }}>Cancel</button>
          <small className="muted">This is recorded in the audit log with your name.</small>
          {error && <small role="alert" className="field__error">{error}</small>}
        </form>
      )}
    </span>
  )
}
