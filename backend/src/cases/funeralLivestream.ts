import { createHash } from 'node:crypto'
import type { FuneralLivestream, Prisma } from '@prisma/client'
import { env } from '../config/env'
import { prisma } from '../lib/prisma'
import { getFuneralSurveyGroup as getActiveCaseWhatsAppGroup } from './funeralSurvey'
import {
  createFacebookLive, enableRelayOutput, facebook, facebookIngest, facebookWatchUrl, getRelayInput,
  hasBroadcastAccounts, hasRelay, isRelayConnected, youtubeClient,
} from './livestreamPlatforms'

const PUBLISH_RETRY_MS = 10_000
const NOTICE_RETRY_MS = 15_000
const NOTICE_WINDOW_MS = 15 * 60_000
export const LIVESTREAM_START_WINDOW_MS = 3 * 60_000

type FacebookBroadcast = { status?: string; broadcast_start_time?: string; permalink_url?: string; secure_stream_url?: string }
type YouTubeBroadcast = { id: string; status?: { lifeCycleStatus?: string; privacyStatus?: string }; contentDetails?: { boundStreamId?: string } }
type YouTubeStream = { id: string; cdn?: { ingestionInfo?: { rtmpsIngestionAddress?: string; streamName?: string } } }

async function publishFacebook(tx: Prisma.TransactionClient, item: FuneralLivestream, title: string) {
  if (!item.facebookVideoId) {
    const created = await createFacebookLive(title)
    await tx.funeralLivestream.update({ where: { caseId: item.caseId }, data: { facebookVideoId: created.id } })
    const destination = facebookIngest(created.secure_stream_url)
    await enableRelayOutput(item.relayInputId!, destination.url, destination.key)
    return null
  }
  const path = encodeURIComponent(item.facebookVideoId)
  const status = await facebook<FacebookBroadcast>(`${path}?fields=status,broadcast_start_time,permalink_url`)
  if (status.status === 'LIVE' && status.broadcast_start_time) return facebookWatchUrl(status.permalink_url)
  if (['LIVE_STOPPED', 'PROCESSING', 'VOD'].includes(status.status ?? '')) throw new Error('The Facebook broadcast has ended.')
  const ingest = (await facebook<FacebookBroadcast>(`${path}?fields=secure_stream_url`)).secure_stream_url
  if (!ingest) throw new Error('Facebook did not provide a secure ingest address.')
  const destination = facebookIngest(ingest)
  await enableRelayOutput(item.relayInputId!, destination.url, destination.key)
  return null
}

async function publishYouTube(tx: Prisma.TransactionClient, item: FuneralLivestream, title: string) {
  const youtube = await youtubeClient()
  let broadcastId = item.youtubeBroadcastId
  if (!broadcastId) {
    const broadcast = await youtube<YouTubeBroadcast>('liveBroadcasts?part=snippet,status,contentDetails', 'POST', {
      snippet: { title, scheduledStartTime: new Date().toISOString() },
      status: { privacyStatus: 'public', selfDeclaredMadeForKids: false },
      contentDetails: { enableAutoStart: true, enableAutoStop: true, monitorStream: { enableMonitorStream: false } },
    })
    broadcastId = broadcast.id
    await tx.funeralLivestream.update({ where: { caseId: item.caseId }, data: { youtubeBroadcastId: broadcastId } })
  }
  const id = encodeURIComponent(broadcastId)
  const current = (await youtube<{ items: YouTubeBroadcast[] }>(`liveBroadcasts?part=status,contentDetails&id=${id}`)).items?.[0]
  if (current?.status?.lifeCycleStatus === 'live' && current.status.privacyStatus === 'public') {
    return `https://www.youtube.com/watch?v=${id}`
  }
  if (['complete', 'revoked'].includes(current?.status?.lifeCycleStatus ?? '')) throw new Error('The YouTube broadcast has ended.')

  let streamId = item.youtubeStreamId
  let stream: YouTubeStream | undefined
  if (!streamId) {
    stream = await youtube<YouTubeStream>('liveStreams?part=snippet,cdn,contentDetails', 'POST', {
      snippet: { title }, cdn: { ingestionType: 'rtmp', resolution: 'variable', frameRate: 'variable' },
      contentDetails: { isReusable: false },
    })
    streamId = stream.id
    await tx.funeralLivestream.update({ where: { caseId: item.caseId }, data: { youtubeStreamId: streamId } })
  }
  const streamParam = encodeURIComponent(streamId)
  if (current?.contentDetails?.boundStreamId !== streamId) await youtube(`liveBroadcasts/bind?part=id&id=${id}&streamId=${streamParam}`, 'POST')
  stream ??= (await youtube<{ items: YouTubeStream[] }>(`liveStreams?part=cdn&id=${streamParam}`)).items?.[0]
  const ingest = stream?.cdn?.ingestionInfo
  if (!ingest?.rtmpsIngestionAddress || !ingest.streamName) throw new Error('YouTube did not provide a secure ingest address.')
  await enableRelayOutput(item.relayInputId!, ingest.rtmpsIngestionAddress, ingest.streamName)
  return null
}

export function livestreamCustomerStatus(item: Pick<FuneralLivestream, 'requestedAt' | 'approvedAt' | 'liveAt' | 'endedAt' | 'noticeSentAt'>) {
  const { requestedAt, approvedAt, liveAt, endedAt, noticeSentAt } = item
  return { requestedAt, approvedAt, liveAt, endedAt, noticeSentAt }
}

export async function publishDueLivestream(now = () => new Date()): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const [claim] = await tx.$queryRaw<{ caseId: string }[]>`
      SELECT case_id AS "caseId" FROM funeral_livestreams
      WHERE live_at IS NULL AND ended_at IS NULL AND publish_next_attempt_at <= ${now()}
      ORDER BY publish_next_attempt_at LIMIT 1 FOR UPDATE SKIP LOCKED
    `
    if (!claim) return false
    const where = { caseId: claim.caseId }
    const item = await tx.funeralLivestream.findUniqueOrThrow({
      where, include: { funeralCase: { select: { deceasedName: true } } },
    })
    let error = 'Waiting for Facebook and YouTube to confirm the broadcast.'
    try {
      if (!item.approvedAt || !item.relayInputId) throw new Error('Coordinator approval and a private feed are required.')
      if (!item.publishDeadline || now() > item.publishDeadline) throw new Error('The broadcast start window expired. Check the feed before retrying.')
      if (!hasBroadcastAccounts || !hasRelay) throw new Error('Livestream authorization or relay configuration is missing.')
      if (!(await getActiveCaseWhatsAppGroup(tx, item.caseId))) throw new Error('The case needs an active WhatsApp group.')
      if (!isRelayConnected(await getRelayInput(item.relayInputId))) throw new Error('The relay is waiting for the encoder feed.')
      const title = (item.funeralCase.deceasedName ? `Funeral service for ${item.funeralCase.deceasedName}` : 'Fidelity funeral service').slice(0, 100)
      const [fb, yt] = await Promise.allSettled([publishFacebook(tx, item, title), publishYouTube(tx, item, title)])
      const facebookUrl = fb.status === 'fulfilled' ? fb.value : null
      const youtubeUrl = yt.status === 'fulfilled' ? yt.value : null
      if (facebookUrl && youtubeUrl) {
        const at = now()
        await tx.funeralLivestream.update({ where, data: {
          liveAt: at, facebookWatchUrl: facebookUrl, youtubeWatchUrl: youtubeUrl,
          publishNextAttemptAt: null, publishError: null, noticeNextAttemptAt: at,
        } })
        return true
      }
      const failures = [fb, yt].flatMap((result, index) => result.status === 'rejected' ? [
        `${index === 0 ? 'Facebook' : 'YouTube'}: ${result.reason instanceof Error ? result.reason.message : 'Could not start.'}`,
      ] : [])
      if (failures.length) error = failures.join(' ')
    } catch (caught) {
      error = caught instanceof Error ? caught.message : 'The broadcast could not start.'
    }
    const next = new Date(now().getTime() + PUBLISH_RETRY_MS)
    await tx.funeralLivestream.update({ where, data: {
      publishError: error, publishNextAttemptAt: item.publishDeadline && next <= item.publishDeadline ? next : null,
    } })
    return true
  }, { timeout: 90_000 })
}

export function liveNoticeText(facebookUrl: string, youtubeUrl: string) {
  return `Your request for funeral livestream coverage has been approved. The service is now live. You can watch on either of these Fidelity channels:\n\nFacebook Live: ${facebookUrl}\nYouTube Live: ${youtubeUrl}`
}

export async function deliverDueLivestreamNotice(
  send: (groupJid: string, text: string, messageId: string) => Promise<boolean>, now = () => new Date(),
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const [claim] = await tx.$queryRaw<{ caseId: string }[]>`
      SELECT case_id AS "caseId" FROM funeral_livestreams
      WHERE live_at IS NOT NULL AND facebook_watch_url IS NOT NULL AND youtube_watch_url IS NOT NULL
        AND ended_at IS NULL AND notice_sent_at IS NULL AND notice_next_attempt_at <= ${now()}
      ORDER BY notice_next_attempt_at LIMIT 1 FOR UPDATE SKIP LOCKED
    `
    if (!claim) return false
    const where = { caseId: claim.caseId }
    const item = await tx.funeralLivestream.findUniqueOrThrow({ where })
    const group = await getActiveCaseWhatsAppGroup(tx, item.caseId)
    const expiresAt = item.liveAt!.getTime() + NOTICE_WINDOW_MS
    const messageId = '3EB0' + createHash('sha256').update(`funeral-livestream:${item.caseId}`).digest('hex').slice(0, 18).toUpperCase()
    let sent = false
    if (group && now().getTime() < expiresAt) {
      try {
        sent = await send(group, liveNoticeText(item.facebookWatchUrl!, item.youtubeWatchUrl!), messageId)
      } catch { /* The bridge will retry with the same message ID. */ }
    }
    const at = now()
    const next = new Date(at.getTime() + NOTICE_RETRY_MS)
    await tx.funeralLivestream.update({ where, data: {
      noticeSentAt: sent ? at : null,
      noticeNextAttemptAt: !sent && next.getTime() < expiresAt ? next : null,
      noticeError: sent ? null : next.getTime() >= expiresAt
        ? 'The WhatsApp announcement was not sent during the live notification window.'
        : 'The funeral WhatsApp group could not be reached. Retrying automatically.',
    } })
    return true
  }, { timeout: 60_000 })
}

export function pollCaseWork(processNext: () => Promise<boolean>, label: string) {
  let running = false
  let stopped = false
  const tick = async () => {
    if (running || stopped) return
    running = true
    try {
      for (let remaining = 10; remaining > 0 && !stopped; remaining -= 1) {
        if (!(await processNext())) break
      }
    } catch (error) {
      console.error(`[funeral-case] ${label} failed:`, error)
    } finally {
      running = false
    }
  }
  const interval = setInterval(() => void tick(), 5_000)
  interval.unref()
  void tick()
  return () => { stopped = true; clearInterval(interval) }
}

export function canPublishFuneralLivestream() {
  return hasRelay && hasBroadcastAccounts && env.alerts.enabled && Boolean(env.alerts.whatsapp.bridgeSecret)
}
