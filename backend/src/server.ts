import { createApp } from './app'
import { env } from './config/env'
import { canPublishFuneralLivestream, pollCaseWork, publishDueLivestream } from './cases/funeralLivestream'
import { hasRelay } from './cases/livestreamPlatforms'

// Preserve the development SMSPoP workaround only when livestream credentials are absent.
if (!env.isProduction && !hasRelay) process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'

process.on('uncaughtException', (err) => {
  console.error('[CRASH GUARD - UNCAUGHT EXCEPTION]:', err)
})

process.on('unhandledRejection', (reason) => {
  console.error('[CRASH GUARD - UNHANDLED REJECTION]:', reason)
})

const startServer = async () => {
  const app = await createApp()
  if (canPublishFuneralLivestream()) pollCaseWork(publishDueLivestream, 'Livestream publish')
  app.listen(env.port, () => {
    console.log(`Backend server running on http://localhost:${env.port}`)
  })
}

startServer().catch((err) => {
  console.error('Failed to start the server:', err)
})
