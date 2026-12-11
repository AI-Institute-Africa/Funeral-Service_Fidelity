import express from 'express'
import cors from 'cors'
import { env } from './config/env'
import { requestLogger } from './middleware/requestLogger'
import { errorHandler, notFoundHandler } from './middleware/errorHandler'
import healthRoute from './routes/healthRoute'
import { createAlertsRuntime } from './alerts'
import { loadSessionUser, requireAdminSession } from './middleware/session'
import { createAuthRouter } from './routes/authRoutes'
import { createPolicyRouter } from './routes/policyRoutes'
import { createFuneralCaseRouter } from './routes/funeralCaseRoutes'
import { createFuneralSurveyRouter } from './routes/funeralSurveyRoutes'
import { createFuneralLivestreamRouter } from './routes/funeralLivestreamRoutes'
import { createOperationsRouter } from './routes/operationsRoutes'
import { createAssistantRouter } from './routes/assistantRoutes'
import { createWhatsAppRouter } from './routes/whatsappRoutes'
import { createMemorialRouter } from './routes/memorialRoutes'
import { createErpRouter } from './routes/erpRoutes'
import { createAccessRouter } from './routes/accessRoutes'
import { createConsentRouter } from './consent/routes'
import { createMarketplaceRouter } from './routes/marketplaceRoutes'
import { createResourceRouter } from './routes/resourceRoutes'
import { createFuneralTaskRouter } from './routes/funeralTaskRoutes'
import { createStaffRouter } from './routes/staffRoutes'
import { createDemoRouter } from './demo/demoRoutes'

/** Builds the API app; the optional alert queue connects lazily on the first dispatch. */
export async function createApp() {
  const app = express()

  app.use(cors({
    origin: env.frontendOrigin,
    credentials: true,
  }))
  // Memorial uploads carry a resized image as a base64 data URL in JSON.
  app.post('/api/me/memorials/:id/photos', express.json({ limit: '2mb' }))
  app.use(express.json())
  app.use(express.urlencoded({ extended: false })) // Twilio and Africa's Talking post forms
  app.use(requestLogger)
  // Responses depend on the signed-in user, so no cache in front of the API (such as a host's nginx) may store them.
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    res.vary('Cookie')
    next()
  })
  app.use('/api', loadSessionUser)

  app.get('/', (_req, res) => {
    res.json({
      name: 'Fidelity Life Assurance Platform API',
      status: 'running',
      environment: env.nodeEnv,
      version: '0.1.0',
    })
  })

  app.use('/api', healthRoute)
  const authRouter = createAuthRouter()
  app.use('/api', authRouter)
  app.use('/api/auth', authRouter)
  app.use('/api', createPolicyRouter())
  app.use('/api', createFuneralCaseRouter())
  app.use('/api', createFuneralSurveyRouter())
  app.use('/api', createFuneralLivestreamRouter())
  app.use('/api', createConsentRouter())
  app.use('/api/admin', requireAdminSession, createAccessRouter())
  app.use('/api', createFuneralTaskRouter())
  app.use('/api', createResourceRouter())
  app.use('/api/admin', createOperationsRouter())
  app.use('/api', createMemorialRouter())
  app.use('/api', createMarketplaceRouter())
  app.use('/api/assistant', createAssistantRouter())
  app.use('/api/whatsapp', createWhatsAppRouter())
  app.use('/api/erp', createErpRouter())
  app.use('/api/admin/staff', createStaffRouter())

  if (env.demoSignIn) app.use('/api/demo', createDemoRouter())

  const alerts = await createAlertsRuntime()
  if (alerts) {
    app.use('/api/alerts', alerts.router)
    app.use('/api/admin', alerts.adminRouter)
  }

  app.use(notFoundHandler)
  app.use(errorHandler)
  return app
}
