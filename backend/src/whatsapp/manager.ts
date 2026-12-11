/**
 * WhatsApp connection manager (ported from Kuwana's manager.ts).
 *
 * Runs inside the dedicated `fidelity-whatsapp` process (src/whatsapp/bridge.ts, bundled to
 * dist-whatsapp/bridge.mjs), never inside the API: a long-lived WebSocket does not belong in request handlers.
 *
 * Differences from Kuwana:
 *  - One company-owned session (SESSION_KEY), paired once by an admin. Kuwana keeps one per user.
 *  - Inbound STOP / START, authenticated staff task commands, and public general-information replies.
 *    Customer replies use the local knowledge base and never query policy or claim records.
 *  - Sends are paced (minimum gap plus jitter) because this is an unofficial client on a business number.
 *
 * Status, QR code and pairing code are written to `whatsapp_connections` so the API can read them
 * without touching the socket.
 */
import fs from 'node:fs'
import path from 'node:path'
import makeWASocket, { DisconnectReason, useMultiFileAuthState, type WASocket } from '@whiskeysockets/baileys'
import { env } from '../config/env'
import { prisma } from '../lib/prisma'
import { getBoss } from '../lib/jobs/boss'
import { PrismaAlertStore } from '../alerts/prismaStore'
import { processOutboxJob } from '../alerts/outbox'
import { recheckOutboxRow } from '../consent/recheck'
import { withFidelitySolutionsLink } from '../cases/fidelitySolutionsDescription'
import { ensureQueues, WHATSAPP_QUEUE_NAME, type SendJob } from '../alerts/queues'
import { handleBaileysStatus, handleInboundText, isStartText, isStopText } from '../alerts/webhooks'
import type { OutboxRow, SendResult } from '../alerts/types'
import { logWhatsAppEvent } from './events'
import { summarizeWhatsAppSockets } from './health'
import { runWhatsAppInOrder } from './messageOrdering'
import { cancelAllReconnects, cancelReconnect, scheduleReconnect } from './pendingReconnect'
import { cleanWhatsAppJid, isWhatsAppUserJid, phoneToWhatsAppJid, whatsappJidToPhone } from './phone'
import { markOpen, nextBackoff, resetBackoff } from './reconnectBackoff'
import { isWhatsAppEnabled } from './settings'
import { requireSuccessfulParticipantUpdate } from './participantUpdate'
import { FuneralTaskError, updateFuneralTaskFromWhatsApp } from '../cases/funeralTaskService'
import { formatFuneralTaskGroupUpdate, formatFuneralTaskReply, parseFuneralTaskCommand } from './taskCommands'
import { answerWhatsAppCustomerMessage } from './customerAssistant'

/** The one paired session. */
export const SESSION_KEY = 'company'

const QR_EXPIRY_MS = 60_000
const PAIRING_EXPIRY_MS = 60_000
const STOP_REPLY = 'You will no longer receive alerts from Fidelity Life on WhatsApp. Reply START to receive them again.'
const START_REPLY = 'You will receive alerts from Fidelity Life on WhatsApp again. Reply STOP at any time to stop.'

const store = new PrismaAlertStore(prisma)

/** Baileys logs every protocol frame at "info"; this swallows it so the process log stays readable. */
const silentLogger: NonNullable<Parameters<typeof makeWASocket>[0]['logger']> = {
  level: 'silent',
  trace: () => {}, debug: () => {}, info: () => {}, warn: () => {}, error: () => {},
  child: () => silentLogger,
}

type SessionEntry = { sock: WASocket; abortController: AbortController }
let session: SessionEntry | undefined

type ConnectionPatch = Partial<{
  status: 'DISCONNECTED' | 'CONNECTING' | 'AWAITING_SCAN' | 'CONNECTED' | 'RECONNECTING' | 'ERROR'
  phone: string | null
  jid: string | null
  qrCode: string | null
  pairingCode: string | null
  qrExpiresAt: Date | null
  pairingExpiresAt: Date | null
  connectedAt: Date | null
  lastActiveAt: Date
  errorMessage: string | null
  sessionDir: string | null
}>

const CLEARED: ConnectionPatch = {
  phone: null, jid: null, qrCode: null, pairingCode: null, qrExpiresAt: null, pairingExpiresAt: null, connectedAt: null,
}

export function getBridgeHealth() {
  return {
    status: 'ok' as const,
    service: 'fidelity-whatsapp',
    uptimeSeconds: Math.floor(process.uptime()),
    sessions: summarizeWhatsAppSockets(session ? [session.sock.ws.isOpen] : []),
  }
}

function sessionDir(): string {
  const dir = path.join(env.alerts.whatsapp.sessionDir, SESSION_KEY)
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  return dir
}

function disconnectStatusCode(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined
  return (err as { output?: { statusCode?: number } }).output?.statusCode
}

async function upsertConnection(data: ConnectionPatch) {
  try {
    await prisma.whatsAppConnection.upsert({
      where: { sessionKey: SESSION_KEY },
      create: { sessionKey: SESSION_KEY, status: 'DISCONNECTED', ...data },
      update: data,
    })
  } catch (err) {
    console.error('[whatsapp/manager] DB upsert error:', err)
  }
}

/** The phone a message came from. WhatsApp may hide it behind a LID; the alternate JID carries the number. */
function senderPhone(key: { remoteJid?: string | null; remoteJidAlt?: string }): string | null {
  for (const candidate of [key.remoteJid, key.remoteJidAlt]) {
    if (candidate && isWhatsAppUserJid(candidate) && cleanWhatsAppJid(candidate).endsWith('@s.whatsapp.net')) {
      return whatsappJidToPhone(candidate)
    }
  }
  return null
}

/**
 * Start (or restart) the company session.
 *   mode 'qr'      - show a QR code for the admin to scan
 *   mode 'pairing' - request an 8-character pairing code for the given phone number
 */
export async function startSession(options: { mode: 'qr' | 'pairing'; phone?: string } = { mode: 'qr' }): Promise<void> {
  // Closes any existing socket quietly. (Kuwana logged it out here, which un-links the phone: a re-pair, not a restart.)
  await closeSocket()

  const dir = sessionDir()
  const abortController = new AbortController()
  await upsertConnection({ status: 'CONNECTING', qrCode: null, pairingCode: null, qrExpiresAt: null, pairingExpiresAt: null, errorMessage: null, sessionDir: dir })
  await logWhatsAppEvent({ type: 'SESSION', status: 'CONNECTING', details: `Starting WhatsApp session (mode: ${options.mode})`, metadata: { mode: options.mode } })
  console.log(`[whatsapp/manager] Starting session (mode=${options.mode})`)

  const { state, saveCreds } = await useMultiFileAuthState(dir)
  const sock = makeWASocket({ auth: state, printQRInTerminal: false, logger: silentLogger })
  session = { sock, abortController }

  sock.ev.on('creds.update', saveCreds)

  sock.ev.on('connection.update', async (update) => {
    if (abortController.signal.aborted) return
    const { connection, lastDisconnect, qr } = update

    if (qr) {
      const qrExpiresAt = new Date(Date.now() + QR_EXPIRY_MS)
      await upsertConnection({ status: 'AWAITING_SCAN', qrCode: qr, pairingCode: null, qrExpiresAt, pairingExpiresAt: null, errorMessage: null })
      await logWhatsAppEvent({ type: 'SESSION', status: 'QR_REQUESTED', details: 'QR code generated for WhatsApp pairing', metadata: { expiresAt: qrExpiresAt.toISOString() } })
    }

    if (connection === 'open') {
      const jid = sock.user?.id ? cleanWhatsAppJid(sock.user.id) : null
      const phone = whatsappJidToPhone(sock.user?.id ?? '')
      console.log(`[whatsapp/manager] Connected (phone=${phone})`)
      // Does not reset the retry count by itself: only a connection that stays up does (see reconnectBackoff).
      markOpen(SESSION_KEY)
      await upsertConnection({
        status: 'CONNECTED', phone: phone || null, jid, qrCode: null, pairingCode: null, qrExpiresAt: null,
        pairingExpiresAt: null, connectedAt: new Date(), lastActiveAt: new Date(), errorMessage: null,
      })
      await logWhatsAppEvent({ type: 'SESSION', status: 'CONNECTED', phone: phone || null, jid, details: 'WhatsApp session established' })
      void retryPendingCaseWhatsAppGroups().catch((error: unknown) => {
        console.error('[whatsapp/manager] Could not recover pending case groups:', error)
      })
    }

    if (connection === 'close') {
      const statusCode = disconnectStatusCode(lastDisconnect?.error)
      const loggedOut = statusCode === DisconnectReason.loggedOut
      console.warn(`[whatsapp/manager] Connection closed (code=${statusCode}, loggedOut=${loggedOut})`)
      session = undefined

      if (loggedOut) {
        resetBackoff(SESSION_KEY)
        try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* already gone */ }
        await upsertConnection({ status: 'DISCONNECTED', ...CLEARED, errorMessage: 'The phone logged this session out. Pair it again to resume sending.' })
        await logWhatsAppEvent({ type: 'SESSION', status: 'DISCONNECTED', details: 'WhatsApp session logged out by the phone', metadata: { statusCode, loggedOut: true } })
      } else if (!abortController.signal.aborted) {
        const { delayMs, attempt } = nextBackoff(SESSION_KEY)
        console.log(`[whatsapp/manager] Reconnecting in ${delayMs}ms (attempt ${attempt})`)
        await upsertConnection({ status: 'RECONNECTING', errorMessage: null })
        await logWhatsAppEvent({ type: 'SESSION', status: 'RECONNECTING', details: `Connection lost; reconnecting in ${delayMs}ms (attempt ${attempt})`, metadata: { statusCode, delayMs, attempt } })
        // Tracked (not a bare setTimeout) so a later stop can cancel it.
        scheduleReconnect(SESSION_KEY, delayMs, () => { if (!abortController.signal.aborted) void startSession(options) })
      }
    }
  })

  // Inbound: STOP / START replies and authenticated staff task commands are supported.
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (abortController.signal.aborted || type !== 'notify') return
    for (const msg of messages) {
      try {
        if (msg.key.fromMe || !msg.key.remoteJid || !isWhatsAppUserJid(msg.key.remoteJid)) continue
        const text = msg.message?.conversation ?? msg.message?.extendedTextMessage?.text
        if (!text) continue
        const command = parseFuneralTaskCommand(text)
        if (command) {
          const phone = senderPhone(msg.key)
          if (!phone) {
            await sock.sendMessage(msg.key.remoteJid, { text: 'I could not verify this WhatsApp number against an active Fidelity staff account. Please update your staff profile contact number or use the staff portal.' })
            continue
          }
          try {
            const task = await updateFuneralTaskFromWhatsApp({ phoneNumber: phone, ...command })
            let groupDeliveryFailed = false
            const group = task.case.whatsappGroup
            if (task.case.whatsappConsentAt && group?.status === 'ACTIVE' && group.groupJid) {
              try {
                await sendTaskTextToJid(group.groupJid, formatFuneralTaskGroupUpdate(task))
              } catch (error) {
                groupDeliveryFailed = true
                console.error('[whatsapp/manager] Could not notify case group about task update:', error)
              }
            }
            await sock.sendMessage(msg.key.remoteJid, {
              text: `${formatFuneralTaskReply(task)}${groupDeliveryFailed ? ' The case group could not be notified; the update is saved.' : ''}`,
            })
          } catch (error) {
            const message = error instanceof FuneralTaskError
              ? error.message
              : 'The task update could not be saved. Please try again or use the staff portal.'
            await sock.sendMessage(msg.key.remoteJid, { text: message })
            if (!(error instanceof FuneralTaskError)) console.error('[whatsapp/manager] Could not apply task command:', error)
          }
          continue
        }
        if (isStopText(text) || isStartText(text)) {
          const phone = senderPhone(msg.key)
          if (!phone) {
            await logWhatsAppEvent({ type: 'INBOUND', status: 'IGNORED', details: 'STOP/START from a hidden (LID) sender with no phone number; cannot opt out', metadata: { jid: msg.key.remoteJid } })
            continue
          }
          await handleInboundText(store, 'whatsapp', phone, text)
          const stopping = isStopText(text)
          await logWhatsAppEvent({ type: 'OPT_OUT', status: stopping ? 'STOP' : 'START', phone, details: `Recipient replied ${stopping ? 'STOP' : 'START'}` })
          await sock.sendMessage(msg.key.remoteJid, { text: stopping ? STOP_REPLY : START_REPLY })
          continue
        }

        const phone = senderPhone(msg.key)
        if (phone && await store.isOptedOut('whatsapp', phone)) continue
        const sender = phone ?? msg.key.remoteJid
        const answer = await answerWhatsAppCustomerMessage(sender, text)
        await sock.sendMessage(msg.key.remoteJid, { text: answer })
      } catch (err) {
        console.error('[whatsapp/manager] Error handling inbound message:', err)
      }
    }
  })

  // Delivery receipts for messages this session sent.
  sock.ev.on('messages.update', async (updates) => {
    for (const { key, update } of updates) {
      if (!key.fromMe || !key.id || typeof update.status !== 'number') continue
      try { await handleBaileysStatus(store, key.id, update.status) } catch (err) { console.warn('[whatsapp/manager] receipt update failed:', err) }
    }
  })

  if (options.mode === 'pairing' && options.phone) {
    const digits = options.phone.replace(/\D/g, '')
    setTimeout(async () => {
      try {
        const code = await sock.requestPairingCode(digits)
        const expiresAt = new Date(Date.now() + PAIRING_EXPIRY_MS)
        await upsertConnection({ status: 'AWAITING_SCAN', pairingCode: code, pairingExpiresAt: expiresAt, qrCode: null, qrExpiresAt: null, errorMessage: null })
        await logWhatsAppEvent({ type: 'SESSION', status: 'PAIRING_REQUESTED', details: 'Pairing code issued (expires in 60s)', metadata: { pairingCode: code } })
      } catch (err) {
        console.error('[whatsapp/manager] Failed to get pairing code:', err)
        await upsertConnection({ status: 'ERROR', errorMessage: 'Could not generate a pairing code. Check the phone number and try again.' })
        await logWhatsAppEvent({ type: 'SESSION', status: 'FAILED', details: `Failed to generate pairing code: ${err instanceof Error ? err.message : String(err)}` })
      }
    }, 3000)
  }
}

async function sendTaskTextToJid(jid: string, text: string): Promise<void> {
  const activeSocket = session?.sock
  if (!env.alerts.enabled) throw new Error('WhatsApp alerts are disabled by the server.')
  if (!(await isWhatsAppEnabled())) throw new Error('WhatsApp is switched off by an admin.')
  if (!activeSocket || !activeSocket.ws.isOpen) throw new Error('No active WhatsApp session.')
  await runWhatsAppInOrder(`outbound:${jid}`, () => paced(async () => {
    await activeSocket.sendMessage(jid, { text })
  }))
}

export async function sendFuneralTaskNotifications(input: {
  staffPhone?: string
  staffText?: string
  groupJid?: string
  groupText?: string
}): Promise<{
  staff: { ok: boolean; error?: string }
  group: { ok: boolean; error?: string }
}> {
  const deliver = async (jid: string | undefined, text: string | undefined) => {
    if (!jid || !text) return { ok: false, error: 'No destination is configured.' }
    try {
      await sendTaskTextToJid(jid, text)
      return { ok: true }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }
  const [staff, group] = await Promise.all([
    deliver(input.staffPhone ? phoneToWhatsAppJid(input.staffPhone) : undefined, input.staffText),
    deliver(input.groupJid, input.groupText),
  ])
  return { staff, group }
}

/** Close the socket without logging out (the phone stays linked) and drop any pending retry. */
async function closeSocket(): Promise<void> {
  cancelReconnect(SESSION_KEY)
  if (!session) return
  const entry = session
  session = undefined
  entry.abortController.abort()
  try { entry.sock.end(undefined) } catch { /* already closed */ }
}

/**
 * Reopen the socket on the saved credentials WITHOUT unlinking the phone. With no saved credentials
 * there is nothing to resume and the session falls through to a QR (status AWAITING_SCAN).
 */
export async function reconnectSession(): Promise<void> {
  resetBackoff(SESSION_KEY)
  await logWhatsAppEvent({ type: 'SESSION', status: 'RECONNECTING', details: 'Manual reconnect requested (credentials kept)', metadata: { manual: true } })
  await startSession()
}

/** Disconnect, and optionally log the device out and purge the saved credentials. */
export async function stopSession(purgeCredentials = false): Promise<void> {
  cancelReconnect(SESSION_KEY)
  const entry = session
  if (entry) {
    session = undefined
    entry.abortController.abort()
    try { await entry.sock.logout() } catch { try { entry.sock.end(undefined) } catch { /* already closed */ } }
  }
  if (purgeCredentials) {
    resetBackoff(SESSION_KEY)
    try { fs.rmSync(sessionDir(), { recursive: true, force: true }) } catch { /* already gone */ }
  }
  await upsertConnection({ status: 'DISCONNECTED', ...CLEARED, errorMessage: null })
  await logWhatsAppEvent({ type: 'SESSION', status: 'DISCONNECTED', details: `Session disconnected by an admin (purge: ${purgeCredentials})`, metadata: { purgeCredentials } })
}

export async function getConnectionStatus() {
  const row = await prisma.whatsAppConnection.findUnique({ where: { sessionKey: SESSION_KEY } })
  return {
    status: row?.status ?? 'DISCONNECTED',
    phone: row?.phone ?? null,
    jid: row?.jid ?? null,
    qrCode: row?.qrCode ?? null,
    pairingCode: row?.pairingCode ?? null,
    qrExpiresAt: row?.qrExpiresAt?.toISOString() ?? null,
    pairingExpiresAt: row?.pairingExpiresAt?.toISOString() ?? null,
    connectedAt: row?.connectedAt?.toISOString() ?? null,
    lastActiveAt: row?.lastActiveAt.toISOString() ?? null,
    errorMessage: row?.errorMessage ?? null,
  }
}

/**
 * Create the case's private coordination group once, then add any consented relatives and
 * assigned Fidelity staff who are not already members. The database claim prevents concurrent
 * API retries from creating duplicate groups for the same case.
 */
export async function syncCaseWhatsAppGroup(caseId: string): Promise<{ status: string; groupJid: string | null }> {
  const record = await prisma.whatsAppCaseGroup.findUnique({
    where: { caseId },
    include: {
      funeralCase: true,
      participants: true,
    },
  })
  if (!record) throw new Error('WhatsApp group record was not found for this case.')
  if (record.status === 'NOT_REQUESTED' || !record.funeralCase.whatsappConsentAt) {
    throw new Error('The case reporter has not consented to WhatsApp group coordination.')
  }
  if (record.status === 'CLOSED') throw new Error('The WhatsApp group for this case is closed.')
  if (!env.alerts.enabled || !(await isWhatsAppEnabled())) throw new Error('WhatsApp sending is disabled by Fidelity.')
  const sock = session?.sock
  if (!sock || !sock.ws.isOpen) throw new Error('The Fidelity WhatsApp gateway is not connected.')

  if (record.status !== 'ACTIVE') {
    const claimed = await prisma.whatsAppCaseGroup.updateMany({
      where: {
        id: record.id,
        OR: [
          { status: { in: ['PENDING', 'FAILED'] } },
          { status: 'CREATING', updatedAt: { lt: new Date(Date.now() - 5 * 60_000) } },
        ],
      },
      data: { status: 'CREATING', error: null },
    })
    if (claimed.count !== 1) {
      const current = await prisma.whatsAppCaseGroup.findUnique({ where: { id: record.id } })
      if (current?.status === 'ACTIVE' && current.groupJid) {
        return syncActiveCaseGroup(record.id, current.groupJid, record.participants, sock)
      }
      if (current?.status === 'CREATING') return { status: 'CREATING', groupJid: null }
      throw new Error('The WhatsApp group is not ready to be created. Refresh the case and retry.')
    }

    try {
      const participants = record.participants.filter((participant) =>
        !participant.removedAt && (participant.participantType === 'STAFF' || participant.consentAt !== null),
      )
      const reporter = participants.find((participant) => participant.participantType === 'REPORTER')
      if (!reporter) throw new Error('The reporter’s consented WhatsApp number is missing.')
      const jids = await resolveGroupParticipants(sock, participants)
      const currentGroups = await sock.groupFetchAllParticipating()
      const recovered = Object.values(currentGroups).find((group) => group.subject === record.groupName)
      const created = recovered ?? await sock.groupCreate(record.groupName, jids)
      if (!created.id) throw new Error('WhatsApp did not return a group identifier.')

      await prisma.whatsAppCaseGroup.update({
        where: { id: record.id },
        data: { status: 'ACTIVE', groupJid: created.id, error: null, solutionsDescriptionNextAttemptAt: new Date() },
      })
      await prisma.whatsAppCaseParticipant.updateMany({
        where: { id: { in: participants.map((participant) => participant.id) } },
        data: { groupId: record.id },
      })
      const saved = await prisma.whatsAppCaseGroup.findUniqueOrThrow({
        where: { id: record.id },
        include: { participants: true },
      })
      await syncActiveCaseGroup(record.id, created.id, saved.participants, sock)
      await sock.sendMessage(created.id, {
        text: `Fidelity Life funeral coordination for ${record.funeralCase.reference}. Please keep case-related coordination in this group. Contact Fidelity staff if you need urgent assistance.`,
      })
      await logWhatsAppEvent({
        type: 'OUTBOUND',
        status: 'GROUP_CREATED',
        jid: created.id,
        details: `Created private coordination group for case ${record.funeralCase.reference}`,
        metadata: { caseId, participantCount: participants.length },
      })
      return { status: 'ACTIVE', groupJid: created.id }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      await prisma.whatsAppCaseGroup.update({
        where: { id: record.id },
        data: { status: 'FAILED', error: message.slice(0, 500) },
      })
      await logWhatsAppEvent({
        type: 'OUTBOUND',
        status: 'FAILED',
        details: `Could not create group for case ${record.funeralCase.reference}: ${message}`,
        metadata: { caseId },
      })
      throw error
    }
  }

  if (!record.groupJid) throw new Error('The WhatsApp group is marked active but has no group identifier.')
  return syncActiveCaseGroup(record.id, record.groupJid, record.participants, sock)
}

async function resolveGroupParticipants(
  sock: WASocket,
  participants: { phoneNumber: string; displayName: string; participantType: string }[],
): Promise<string[]> {
  const jids: string[] = []
  for (const participant of participants) {
    const jid = phoneToWhatsAppJid(participant.phoneNumber)
    const matches = await sock.onWhatsApp(jid)
    if (!matches?.some((match) => match.exists)) {
      throw new Error(`The WhatsApp number for ${participant.displayName} is not available on WhatsApp.`)
    }
    jids.push(jid)
  }
  return [...new Set(jids)]
}

async function syncActiveCaseGroup(
  groupId: string,
  groupJid: string,
  participants: { id: string; phoneNumber: string; displayName: string; participantType: string; consentAt: Date | null; addedAt: Date | null; removedAt: Date | null }[],
  sock: WASocket,
): Promise<{ status: string; groupJid: string | null }> {
  try {
    const pending = participants.filter((participant) =>
      !participant.removedAt && !participant.addedAt && (participant.participantType === 'STAFF' || participant.consentAt !== null),
    )
    const removed = participants.filter((participant) => participant.removedAt && participant.addedAt)
    if (!pending.length && !removed.length) {
      await prisma.whatsAppCaseGroup.update({ where: { id: groupId }, data: { error: null } })
      return { status: 'ACTIVE', groupJid }
    }
    const metadata = await sock.groupMetadata(groupJid)
    const existing = new Set(metadata.participants.map((participant) => cleanWhatsAppJid(participant.id)))
    const addedIds: string[] = []
    const removedIds: string[] = []
    for (const participant of removed) {
      const jid = phoneToWhatsAppJid(participant.phoneNumber)
      if (existing.has(cleanWhatsAppJid(jid))) {
        requireSuccessfulParticipantUpdate(await sock.groupParticipantsUpdate(groupJid, [jid], 'remove'), participant.phoneNumber, 'remove')
      }
      removedIds.push(participant.id)
    }
    for (const participant of pending) {
      const jid = phoneToWhatsAppJid(participant.phoneNumber)
      if (!existing.has(cleanWhatsAppJid(jid))) {
        const lookupResults = await sock.onWhatsApp(jid)
        const lookup = lookupResults?.[0]
        if (!lookup?.exists) throw new Error(`The WhatsApp number for ${participant.displayName} is not available on WhatsApp.`)
        requireSuccessfulParticipantUpdate(await sock.groupParticipantsUpdate(groupJid, [jid], 'add'), participant.phoneNumber, 'add')
      }
      addedIds.push(participant.id)
    }
    if (addedIds.length) {
      await prisma.whatsAppCaseParticipant.updateMany({
        where: { id: { in: addedIds } },
        data: { groupId, addedAt: new Date() },
      })
    }
    if (removedIds.length) {
      await prisma.whatsAppCaseParticipant.updateMany({
        where: { id: { in: removedIds } },
        data: { addedAt: null },
      })
    }
    await prisma.whatsAppCaseGroup.update({ where: { id: groupId }, data: { error: null } })
    return { status: 'ACTIVE', groupJid }
  } catch (error) {
    await prisma.whatsAppCaseGroup.update({
      where: { id: groupId },
      data: { error: (error instanceof Error ? error.message : String(error)).slice(0, 500) },
    })
    throw error
  }
}

async function retryPendingCaseWhatsAppGroups(): Promise<void> {
  const groups = await prisma.whatsAppCaseGroup.findMany({
    where: {
      funeralCase: { whatsappConsentAt: { not: null } },
      OR: [
        { status: { in: ['PENDING', 'FAILED'] } },
        { status: 'CREATING', updatedAt: { lt: new Date(Date.now() - 5 * 60_000) } },
        {
          status: 'ACTIVE',
          participants: {
            some: {
              OR: [
                { addedAt: null, removedAt: null, OR: [{ participantType: 'STAFF' }, { consentAt: { not: null } }] },
                { addedAt: { not: null }, removedAt: { not: null } },
              ],
            },
          },
        },
      ],
    },
    select: { caseId: true },
    orderBy: { updatedAt: 'asc' },
    take: 25,
  })
  for (const group of groups) {
    try {
      await syncCaseWhatsAppGroup(group.caseId)
    } catch (error) {
      console.error(`[whatsapp/manager] Automatic group retry failed for case ${group.caseId}:`, error)
    }
  }
}

/** On bridge startup, resume the session if it was active before the restart. */
export async function recoverSession(): Promise<void> {
  try {
    const row = await prisma.whatsAppConnection.findUnique({ where: { sessionKey: SESSION_KEY } })
    if (row && ['CONNECTED', 'RECONNECTING', 'AWAITING_SCAN'].includes(row.status)) {
      console.log('[whatsapp/manager] Recovering previous session')
      void startSession()
    }
  } catch (err) {
    console.warn('[whatsapp/manager] Failed to recover session:', err)
  }
}

// ---- sending ----

const MIN_INTERVAL_MS = env.alerts.whatsapp.minIntervalMs
const JITTER_MS = env.alerts.whatsapp.jitterMs
let gate: Promise<unknown> = Promise.resolve()
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Global pacing: every send waits a minimum gap plus jitter after the previous one, so traffic does not look automated. */
function paced<T>(fn: () => Promise<T>): Promise<T> {
  const run = gate.then(async () => {
    await sleep(MIN_INTERVAL_MS + Math.random() * JITTER_MS)
    return fn()
  })
  gate = run.catch(() => undefined)
  return run
}

async function sendRow(row: OutboxRow): Promise<SendResult> {
  const provider = 'baileys'
  if (!env.alerts.enabled) return { ok: false, provider, error: 'Alerts are disabled by the server', retryable: false }
  if (!(await isWhatsAppEnabled())) return { ok: false, provider, error: 'WhatsApp is switched off by an admin', retryable: false }
  const sock = session?.sock
  if (!sock || !sock.ws.isOpen) return { ok: false, provider, error: 'No active WhatsApp session', retryable: true }

  const jid = phoneToWhatsAppJid(row.recipient)
  return paced(async () => {
    try {
      // The real validator of "does this number have WhatsApp". If the check itself fails, try the send anyway.
      const lookup = await sock.onWhatsApp(jid).catch(() => undefined)
      if (lookup && lookup[0] && lookup[0].exists === false) {
        return { ok: false, provider, error: 'Number is not on WhatsApp', retryable: false }
      }
      try { await sock.sendPresenceUpdate('composing', jid) } catch { /* cosmetic */ }
      const sent = await sock.sendMessage(jid, { text: row.body })
      try { await sock.sendPresenceUpdate('paused', jid) } catch { /* cosmetic */ }
      return { ok: true, provider, messageId: sent?.key.id ?? undefined }
    } catch (err) {
      return { ok: false, provider, error: err instanceof Error ? err.message : String(err), retryable: true }
    }
  })
}

export async function sendCaseWhatsAppMessage(jid: string, text: string, messageId: string): Promise<boolean> {
  if (!env.alerts.enabled || !(await isWhatsAppEnabled())) return false
  return paced(async () => {
    const sock = session?.sock
    if (!sock?.ws.isOpen) return false
    const result = await sock.sendMessage(jid, { text, linkPreview: null }, { messageId })
    return Boolean(result?.key.id === messageId)
  })
}

export async function addFidelitySolutionsToDescription(jid: string): Promise<boolean> {
  if (!env.alerts.enabled || !(await isWhatsAppEnabled())) return false
  const sock = session?.sock
  if (!sock?.ws.isOpen) return false
  const current = (await sock.groupMetadata(jid)).desc ?? ''
  const description = withFidelitySolutionsLink(current)
  if (description !== current) await sock.groupUpdateDescription(jid, description)
  return true
}

/** Consume the send-whatsapp queue. Different recipients progress concurrently; one recipient's messages stay in order. */
export async function registerQueueWorker(): Promise<void> {
  const boss = await getBoss('fidelity-whatsapp')
  await ensureQueues(boss)

  await boss.work<SendJob>(
    WHATSAPP_QUEUE_NAME,
    { batchSize: 1, localConcurrency: 4, pollingIntervalSeconds: 0.5 },
    async (jobs) => {
      for (const job of jobs) {
        const row = await store.get(job.data.outboxId)
        if (!row) continue
        await runWhatsAppInOrder(`outbound:${row.recipient}`, async () => {
          const outcome = await processOutboxJob({ store, send: sendRow, recheckMarketing: recheckOutboxRow() }, row.id)
          await logWhatsAppEvent({
            type: 'QUEUE', status: outcome === 'sent' ? 'SENT' : outcome === 'retry' ? 'RETRIED' : outcome === 'failed' ? 'FAILED' : 'IGNORED',
            phone: row.recipient, details: `Outbox ${row.id} -> ${outcome}`, metadata: { jobId: job.id, outboxId: row.id },
          })
          // Throwing hands the job back to pg-boss, which applies its retry delay.
          if (outcome === 'retry') throw new Error(`Send failed; will retry (outbox ${row.id})`)
        })
      }
    },
  )
  console.log(`[whatsapp/manager] Queue worker registered for "${WHATSAPP_QUEUE_NAME}"`)
}

/** Graceful shutdown: close the socket and cancel any pending reconnect. */
export async function shutdown(): Promise<void> {
  cancelAllReconnects()
  await closeSocket()
}
