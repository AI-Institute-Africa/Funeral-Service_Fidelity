import dotenv from 'dotenv'

dotenv.config()

const nodeEnv = process.env.NODE_ENV || 'development'
const jwtSecret = process.env.JWT_SECRET || ''

// No environment runs on a missing or sample secret: sessions and sign-in codes are signed with it.
if (jwtSecret.length < 32 || jwtSecret === 'development-secret-change-me') {
  throw new Error(
    'JWT_SECRET must be set to a strong value (32+ characters) in every environment. Generate one with: node -e "console.log(require(\'node:crypto\').randomBytes(48).toString(\'base64url\'))"',
  )
}

export const env = {
  port: Number(process.env.PORT || 4001),
  nodeEnv,
  isProduction: nodeEnv === 'production',
  databaseUrl: process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/funeral_service_dev?schema=public',
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  /** Encrypts staff authenticator secrets. Only read when a staff member enrols or signs in with a code. */
  mfaEncryptionKey: process.env.MFA_ENCRYPTION_KEY || '',
  /** Staff are signed out after this many minutes without activity. */
  staffIdleMinutes: Number(process.env.STAFF_IDLE_MINUTES || 15),
  frontendOrigin: process.env.FRONTEND_ORIGIN || 'http://localhost:3000',
  /** Hosted demo only: mounts /api/demo so visitors can skip sign-in as a seeded persona. Never enable next to real data. */
  demoSignIn: process.env.DEMO_SIGNIN_ENABLED === 'true',
  databasePoolMax: Number(process.env.DATABASE_POOL_MAX || 5),
  queueSchema: process.env.PGBOSS_SCHEMA || 'pgboss',
  livestream: {
    cloudflareAccountId: process.env.FUNERAL_LIVE_CLOUDFLARE_ACCOUNT_ID || '',
    cloudflareToken: process.env.FUNERAL_LIVE_CLOUDFLARE_TOKEN || '',
    facebookPageId: process.env.FUNERAL_LIVE_FACEBOOK_PAGE_ID || '',
    facebookPageToken: process.env.FUNERAL_LIVE_FACEBOOK_PAGE_TOKEN || '',
    youtubeChannelId: process.env.FUNERAL_LIVE_YOUTUBE_CHANNEL_ID || '',
    youtubeClientId: process.env.FUNERAL_LIVE_YOUTUBE_CLIENT_ID || '',
    youtubeClientSecret: process.env.FUNERAL_LIVE_YOUTUBE_CLIENT_SECRET || '',
    youtubeRefreshToken: process.env.FUNERAL_LIVE_YOUTUBE_REFRESH_TOKEN || '',
  },
  alerts: {
    /** Master kill switch. Nothing is sent, and no worker runs, unless this is true. */
    enabled: process.env.ALERTS_ENABLED === 'true',
    /** `log` writes messages to the console instead of calling a provider. */
    mode: (process.env.ALERTS_MODE === 'live' ? 'live' : 'log') as 'live' | 'log',
    /** Interim shared secret for the dispatch/outbox endpoints until user authentication exists. */
    apiToken: process.env.ALERTS_API_TOKEN || '',
    smsProvider: (process.env.SMS_PROVIDER || '').toLowerCase(),
    smspop: {
      baseUrl: (process.env.SMSPOP_BASE_URL || 'https://smspop.co.zw/api').replace(/\/+$/, ''),
      senderId: process.env.SMSPOP_SENDER_ID || '',
      campaignName: process.env.SMSPOP_CAMPAIGN_NAME || '',
      apiKey: process.env.SMSPOP_API_KEY || process.env.SMS_API_KEY || '',
    },
    africasTalking: {
      apiKey: process.env.AFRICASTALKING_API_KEY || '',
      username: process.env.AFRICASTALKING_USERNAME || '',
      from: process.env.AFRICASTALKING_FROM || '',
      callbackSecret: process.env.AFRICASTALKING_CALLBACK_SECRET || '',
    },
    twilio: {
      accountSid: process.env.TWILIO_ACCOUNT_SID || '',
      authToken: process.env.TWILIO_AUTH_TOKEN || '',
      from: process.env.TWILIO_PHONE_NUMBER || '',
    },
    whatsapp: {
      /** Shared secret between the API and the bridge's localhost control server. The bridge refuses to start without it. */
      bridgeSecret: process.env.WHATSAPP_BRIDGE_SECRET || '',
      bridgePort: Number(process.env.WHATSAPP_INTERNAL_PORT || 3003),
      /** Where Baileys keeps the paired session's credentials. Must be a persistent, private directory. */
      sessionDir: process.env.WHATSAPP_SESSION_DIR || '.whatsapp-session',
      /** Pacing for an unofficial client on a business number: minimum gap between sends, plus random jitter. */
      minIntervalMs: Number(process.env.WHATSAPP_MIN_INTERVAL_MS || 1500),
      jitterMs: Number(process.env.WHATSAPP_JITTER_MS || 1000),
    },
    /** Public base URL providers call back to, for status webhooks. */
    publicBaseUrl: process.env.PUBLIC_BASE_URL || '',
  },
}
