import { env } from '../config/env'

const config = env.livestream
const cloudflareBase = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(config.cloudflareAccountId)}/stream/live_inputs`
const facebookBase = 'https://graph.facebook.com/v27.0'
const youtubeBase = 'https://www.googleapis.com/youtube/v3'

export const hasRelay = Boolean(config.cloudflareAccountId && config.cloudflareToken)
export const hasBroadcastAccounts = Boolean(
  config.facebookPageId && config.facebookPageToken && config.youtubeChannelId &&
  config.youtubeClientId && config.youtubeClientSecret && config.youtubeRefreshToken,
)

async function request<T>(provider: string, url: string, options: RequestInit): Promise<T> {
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') throw new Error('Streaming requests require TLS certificate verification.')
  let response: Response
  try {
    response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(7000) })
  } catch {
    throw new Error(`${provider} could not be reached.`)
  }
  if (!response.ok) throw new Error(`${provider} returned HTTP ${response.status}.`)
  if (response.status === 204) return undefined as T
  return await response.json() as T
}

type RelayInput = {
  uid: string
  rtmps: { url: string; streamKey: string }
  status?: string | { current?: { state?: string } }
}
type RelayOutput = { uid: string; url: string; streamKey: string; enabled?: boolean }

async function relay<T>(path: string, method = 'GET', data?: unknown, key?: string) {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${config.cloudflareToken}`,
    'Content-Type': 'application/json',
  }
  if (key) headers['Idempotency-Key'] = key
  const response = await request<{ success: boolean; result: T }>('Streaming relay', cloudflareBase + path, {
    method, headers, body: data === undefined ? undefined : JSON.stringify(data),
  })
  if (method === 'DELETE' && !response) return undefined as T
  if (!response?.success) throw new Error('The streaming relay could not complete the request.')
  return response.result
}

export function createRelayInput(caseId: string, reference: string) {
  return relay<RelayInput>('', 'POST', {
    meta: { name: `Fidelity ${reference}` }, recording: { mode: 'off', requireSignedURLs: true },
  }, `fidelity-funeral-${caseId}`)
}

export const getRelayInput = (id: string) => relay<RelayInput>(`/${encodeURIComponent(id)}`)
export const deleteRelayInput = (id: string) => relay<void>(`/${encodeURIComponent(id)}`, 'DELETE')

export function isRelayConnected(input: RelayInput) {
  const state = typeof input.status === 'string' ? input.status : input.status?.current?.state
  return state === 'connected' || state === 'reconnected'
}

export async function enableRelayOutput(inputId: string, url: string, streamKey: string) {
  const path = `/${encodeURIComponent(inputId)}/outputs`
  const outputs = await relay<RelayOutput[]>(path)
  const existing = outputs.find((output) => output.url === url && output.streamKey === streamKey)
  if (!existing) await relay(path, 'POST', { url, streamKey, enabled: true })
  else if (existing.enabled === false) await relay(`${path}/${encodeURIComponent(existing.uid)}`, 'PUT', { url, streamKey, enabled: true })
}

export async function facebook<T>(path: string, fields?: Record<string, string | boolean>) {
  return request<T>('Facebook', `${facebookBase}/${path}`, {
    method: fields ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${config.facebookPageToken}`, 'Content-Type': 'application/json' },
    body: fields ? JSON.stringify(fields) : undefined,
  })
}

export async function createFacebookLive(title: string) {
  const page = await facebook<{ id: string }>('me?fields=id')
  if (page.id !== config.facebookPageId) throw new Error('Facebook authorization does not match the configured Fidelity Page.')
  return facebook<{ id: string; secure_stream_url: string }>(`${encodeURIComponent(config.facebookPageId)}/live_videos`, {
    title, status: 'LIVE_NOW', stop_on_delete_stream: true,
  })
}

export function facebookIngest(fullUrl: string) {
  const url = new URL(fullUrl)
  const separator = url.pathname.lastIndexOf('/')
  const key = url.pathname.slice(separator + 1) + url.search
  if (url.protocol !== 'rtmps:' || !url.hostname.endsWith('.facebook.com') || separator < 1 || !key || url.username || url.password || url.hash) {
    throw new Error('Facebook did not return a valid secure ingest address.')
  }
  return { url: `rtmps://${url.host}${url.pathname.slice(0, separator)}`, key }
}

export function facebookWatchUrl(permalink?: string) {
  const liveTab = 'https://www.facebook.com/FidelityFuneral/live/'
  if (!permalink) return liveTab
  try {
    const url = new URL(permalink, liveTab)
    if (url.protocol === 'https:' && ['facebook.com', 'www.facebook.com'].includes(url.hostname) && !url.username && !url.password) return url.href
  } catch { /* Fall back to the Page's Live tab. */ }
  return liveTab
}

export async function youtubeClient() {
  const { access_token: token } = await request<{ access_token: string }>('Google authorization', 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      client_id: config.youtubeClientId, client_secret: config.youtubeClientSecret,
      refresh_token: config.youtubeRefreshToken, grant_type: 'refresh_token',
    }),
  })
  async function youtube<T>(path: string, method: 'GET' | 'POST' = 'GET', data?: unknown) {
    return request<T>('YouTube', `${youtubeBase}/${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: data === undefined ? undefined : JSON.stringify(data),
    })
  }
  const channels = await youtube<{ items: { id: string }[] }>('channels?part=id&mine=true')
  if (channels.items?.length !== 1 || channels.items[0].id !== config.youtubeChannelId) {
    throw new Error('YouTube authorization does not match the configured Fidelity channel.')
  }
  return youtube
}
