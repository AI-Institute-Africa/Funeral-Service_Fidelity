/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_MODE?: string
  readonly VITE_API_BASE_URL?: string
  readonly VITE_DEMO_MODE?: string
  readonly VITE_DEMO_SIGN_IN_URL?: string
  readonly VITE_HOSTED_DEMO?: string
  readonly VITE_WHATSAPP_BUSINESS_NUMBER?: string
  readonly VITE_RIFTS_BASE_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
