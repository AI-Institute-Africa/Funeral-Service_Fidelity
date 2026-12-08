import type { Router } from 'express'
import { env } from '../config/env'
import { getBoss } from '../lib/jobs/boss'
import { prisma } from '../lib/prisma'
import { createAdminRouter } from './adminRoutes'
import { PrismaAlertStore } from './prismaStore'
import { ensureQueues, enqueueOutbox } from './queues'
import { createAlertsRouter } from './routes'
import type { AlertStore } from './types'

export interface AlertsRuntime { router: Router; adminRouter: Router; store: AlertStore }

/**
 * Wires the alert pipeline into the API: the Prisma store, the pg-boss queue the API sends jobs to, and the
 * routers. Returns null (and mounts nothing) unless ALERTS_ENABLED=true.
 *
 * The API only enqueues. SMS is sent by the worker (src/worker.ts) and WhatsApp by the bridge
 * (src/whatsapp/bridge.ts); both must be running for messages to leave.
 */
export async function createAlertsRuntime(): Promise<AlertsRuntime | null> {
  if (!env.alerts.enabled) return null
  const store = new PrismaAlertStore(prisma)
  let queueReady: Promise<Awaited<ReturnType<typeof getBoss>>> | undefined
  const getReadyQueue = () => {
    if (!queueReady) {
      const starting = getBoss('fidelity-api').then(async (boss) => {
        await ensureQueues(boss)
        return boss
      })
      queueReady = starting
      void starting.catch((error: unknown) => {
        console.error('[alerts] queue initialization failed; the next dispatch will retry:', error)
        if (queueReady === starting) queueReady = undefined
      })
    }
    return queueReady
  }
  console.log(`[alerts] enabled, mode=${env.alerts.mode}; queue connects on first dispatch`)
  return {
    store,
    router: createAlertsRouter(store, async (row) => enqueueOutbox(await getReadyQueue(), row)),
    adminRouter: createAdminRouter(),
  }
}
