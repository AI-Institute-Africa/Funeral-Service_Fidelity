import { useMutation } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Callout } from '@/components/ui/Callout'
import { getErrorMessage } from '@/lib/api-error'
import { unsubscribe } from './api'

/** The page behind the "stop these messages" link in every advert. One button, no sign-in. */
export default function UnsubscribePage() {
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const stop = useMutation({ mutationFn: unsubscribe })

  return (
    <main className="container status-page" id="main-content">
      <h1>Stop adverts from Fidelity</h1>
      {stop.isSuccess ? (
        <Callout tone="success">Done. You will get no more adverts, deals or offers from Fidelity. Messages about your policy or a funeral case continue.</Callout>
      ) : (
        <>
          <p className="muted">This stops all adverts, deals, partner offers and research messages on every channel. Messages about your policy or a funeral case will continue.</p>
          {!token && <Callout tone="danger">This link is incomplete. Reply STOP to the message instead.</Callout>}
          {stop.error && <Callout tone="danger">{getErrorMessage(stop.error)}</Callout>}
          <button className="btn btn--primary" type="button" disabled={!token || stop.isPending} onClick={() => stop.mutate(token)}>
            {stop.isPending ? 'Stopping…' : 'Stop all adverts'}
          </button>
        </>
      )}
    </main>
  )
}
