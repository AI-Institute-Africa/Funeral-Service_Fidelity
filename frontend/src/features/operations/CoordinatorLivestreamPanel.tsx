import { useEffect, useState, type FormEvent } from 'react'
import {
  approveLivestream, endLivestream, getCoordinatorLivestream, prepareLivestreamFeed, type CoordinatorLivestream,
} from './cases-api'

export function CoordinatorLivestreamPanel({ caseId, canEdit }: { caseId: string; canEdit: boolean }) {
  const [status, setStatus] = useState<CoordinatorLivestream>()
  const [feed, setFeed] = useState<{ server: string; streamKey: string }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    let timer: number | undefined
    async function refresh() {
      try {
        const next = await getCoordinatorLivestream(caseId)
        if (!active) return
        setStatus(next)
        if (next.endedAt) setFeed(undefined)
      } catch (caught) {
        if (active) setError(caught instanceof Error ? caught.message : 'Coverage status could not be loaded.')
      } finally {
        if (active) timer = window.setTimeout(() => void refresh(), 5000)
      }
    }
    void refresh()
    return () => { active = false; window.clearTimeout(timer) }
  }, [caseId])

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try {
      await action()
      setStatus(await getCoordinatorLivestream(caseId))
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The livestream action could not be completed.')
    } finally {
      setBusy(false)
    }
  }

  function approve(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    if (values.get('audioChecked') !== 'on' || values.get('videoChecked') !== 'on') return
    void run(() => approveLivestream(caseId))
  }

  const awaitingApproval = status && !status.publishing && !status.liveAt && !status.endedAt
  return (
    <div className="cases__invite">
      {error && <p className="cases__error" role="alert">{error}</p>}
      {!status && !error && <p role="status">Loading livestream request…</p>}
      {status?.endedAt && <p role="status">The encoder feed has been stopped.</p>}
      {awaitingApproval && (
        <>
          {!status.relayConfigured && <p>The private streaming relay is awaiting setup.</p>}
          {!status.publishingConfigured && <p>Publishing requires the Facebook and YouTube account connections and a configured WhatsApp bridge.</p>}
          {!status.groupReady && <p>Activate the funeral WhatsApp group before going live.</p>}
          {canEdit && status.relayConfigured && (
            <div className="cluster">
              <button className="btn btn--outline" type="button" disabled={busy} onClick={() => void run(async () => setFeed(await prepareLivestreamFeed(caseId)))}>
                {status.feedPrepared ? 'Show encoder settings' : 'Prepare private encoder feed'}
              </button>
            </div>
          )}
          {canEdit && feed && (
            <>
              <label className="field"><span className="field__label">RTMPS server</span><input className="input" readOnly value={feed.server} /></label>
              <details>
                <summary>Reveal private stream key</summary>
                <label className="field"><span className="field__label">Private stream key</span><input className="input" autoComplete="off" readOnly value={feed.streamKey} /></label>
              </details>
            </>
          )}
          {canEdit && status.feedPrepared && (
            <form className="cases__invite" onSubmit={approve}>
              <p>Start the private feed from OBS or your encoder. Use the preview and audio monitor to check the feed before approving the public broadcast.</p>
              <label className="cases__consent"><input type="checkbox" name="audioChecked" required /><span>I checked that the audio is clear.</span></label>
              <label className="cases__consent"><input type="checkbox" name="videoChecked" required /><span>I checked that the video is clear.</span></label>
              <button className="btn btn--primary" disabled={busy || !status.publishingConfigured || !status.groupReady} type="submit">
                {status.approvedAt ? 'Retry starting both broadcasts' : 'Approve and go live'}
              </button>
            </form>
          )}
        </>
      )}
      {status?.publishing && <p role="status">Approved. Waiting for Facebook and YouTube to confirm they’re live.</p>}
      {status && !status.endedAt && status.publishError && <p className="muted">{status.publishError}</p>}
      {status?.liveAt && !status.endedAt && (
        <p role="status">{status.noticeSentAt ? 'Both broadcasts are live. The watch links were sent to the funeral WhatsApp group.' : 'Both broadcasts are live. The WhatsApp announcement is pending.'}</p>
      )}
      {status?.noticeError && <p className="cases__error" role="alert">{status.noticeError}</p>}
      {canEdit && status?.approvedAt && !status.endedAt && (
        <div className="cluster">
          <button className="btn btn--outline" type="button" disabled={busy} onClick={() => void run(() => endLivestream(caseId))}>End broadcast</button>
        </div>
      )}
    </div>
  )
}
