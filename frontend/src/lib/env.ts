const API_MODES = ['mock', 'live'] as const
type ApiMode = (typeof API_MODES)[number]

function readApiMode(raw: string | undefined, isProduction: boolean): ApiMode {
  if (raw === undefined || raw === '') return isProduction ? 'live' : 'mock'
  if ((API_MODES as readonly string[]).includes(raw)) return raw as ApiMode
  throw new Error(`Invalid VITE_API_MODE "${raw}". Expected one of: ${API_MODES.join(', ')}.`)
}

export function resolveApiMode(raw: string | undefined, isProduction: boolean): ApiMode {
  const mode = readApiMode(raw, isProduction)
  if (isProduction && mode === 'mock') {
    throw new Error('VITE_API_MODE=mock is only supported for local development. Set VITE_API_MODE=live for production builds.')
  }
  return mode
}

function readWhatsAppBusinessNumber(raw: string | undefined): string {
  if (!raw?.trim()) return ''
  const number = raw.trim().replace(/[\s()+-]/g, '')
  if (!/^[1-9]\d{7,14}$/.test(number)) {
    throw new Error('VITE_WHATSAPP_BUSINESS_NUMBER must be an international phone number in E.164 format.')
  }
  return number
}

const apiMode = resolveApiMode(import.meta.env.VITE_API_MODE, import.meta.env.PROD)

export const env = {
  apiMode,
  /** True when the app should serve built-in sample data instead of calling the API. */
  useMock: apiMode === 'mock',
  /** Set by the throwaway local demo launcher; never set in a production build. */
  demoSignInUrl: import.meta.env.DEV ? import.meta.env.VITE_DEMO_SIGN_IN_URL : undefined,
  apiBaseUrl: (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/+$/, ''),
  whatsappBusinessNumber: readWhatsAppBusinessNumber(import.meta.env.VITE_WHATSAPP_BUSINESS_NUMBER),
} as const
