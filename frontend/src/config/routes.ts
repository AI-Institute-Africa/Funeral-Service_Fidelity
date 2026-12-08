export const paths = {
  home: '/',
  funeralSupport: '/funeral-support',
  provider: '/provider-portal',
  portalRequests: '/provider-portal/requests',
  portalOrders: '/provider-portal/orders',
  portalCustomers: '/provider-portal/customers',
  portalProviders: '/provider-portal/providers',
  portalActivity: '/provider-portal/activity',
  portalMessaging: '/provider-portal/messaging',
  portalOperations: '/provider-portal/operations',
  portalPolicyImport: '/provider-portal/policies/import',
  portalFuneralCases: '/provider-portal/funeral-cases',
  portalUsers: '/provider-portal/users',
  portalConsent: '/provider-portal/consent',
  portalAudit: '/provider-portal/audit-log',
  portalAssetsInventory: '/provider-portal/assets-inventory',
  portalFleet: '/provider-portal/fleet',
  portalStaff: '/provider-portal/staff',
  portalTasks: '/provider-portal/tasks',
  login: '/login',
  signup: '/signup',
  account: '/account',
  accountPolicy: '/account/policy',
  accountRequests: '/account/requests',
  accountFuneralCases: '/account/funeral-cases',
  accountMemorials: '/account/memorials',
  accountMemorialNew: '/account/memorials/new',
  accountFamilyHistory: '/account/family-history',
  accountFuneralRecords: '/account/funeral-records',
  accountFuneralStreaming: '/account/funeral-streaming',
  accountExhumationCoverage: '/account/exhumation-coverage',
  accountChemaWallet: '/account/chema-wallet',
  accountEstate: '/account/estate',
  accountAftercare: '/account/aftercare',
  accountAlerts: '/account/alerts',
  accountProcession: '/account/funeral-day',
  accountOrders: '/account/orders',
  accountProfile: '/account/profile',
  accountPrivacy: '/account/privacy',
  consent: '/consent',
  consentUnsubscribe: '/consent/unsubscribe',
  memorials: '/memorials',
  marketplace: '/marketplace',
  checkout: '/checkout',
  contribute: '/contribute',
  about: '/about',
  cemeteries: '/cemeteries',
  assistant: '/support-assistant',
  digitalServices: '/digital-services',
} as const

/** Link to a section of the home page, e.g. `anchor('plans')` -> `/#plans`. */
export const anchor = (id: string) => `/#${id}`

/** The public page of a memorial. */
export const memorialPath = (slug: string) => `${paths.memorials}/${slug}`

/** A product page in the marketplace, optionally arriving on behalf of a memorial's person. */
export const productPath = (id: string, inMemoryOf?: string) =>
  `${paths.marketplace}/${id}${inMemoryOf ? `?inMemoryOf=${encodeURIComponent(inMemoryOf)}` : ''}`

/** One of the customer's orders. */
export const orderPath = (id: string, query = '') => `${paths.accountOrders}/${id}${query}`

/** The owner's editor for a memorial, optionally on a tab (`story`, `photos`, ...). */
export const accountMemorialPath = (id: string, tab?: string) =>
  `${paths.accountMemorials}/${id}${tab ? `?tab=${tab}` : ''}`

export const funeralRecordPath = (id: string) => `${paths.accountFuneralRecords}/${id}`
export const funeralStreamingPath = (id: string) => `${paths.accountFuneralStreaming}/${id}`
export const exhumationCoveragePath = (id: string) => `${paths.accountExhumationCoverage}/${id}`

/** A Chema Wallet funeral case workspace. */
export const chemaCasePath = (id: string) => `${paths.accountChemaWallet}/${id}`

/** Public Chema Wallet contribution page for a specific funeral contribution token. */
export const contributePath = (token: string) => `${paths.contribute}/${token}`

/** Document title per route; unknown paths fall back to the not-found title. */
export const pageTitles: Record<string, string> = {
  [paths.home]: 'Fidelity Life Assurance of Zimbabwe | Funeral Services, Memorials & Family Support',
  [paths.funeralSupport]: 'Funeral support | Fidelity Life Assurance of Zimbabwe',
  [paths.provider]: 'Staff portal | Fidelity Life Assurance of Zimbabwe',
  [paths.portalRequests]: 'Requests | Staff portal | Fidelity Life Assurance of Zimbabwe',
  [paths.portalOrders]: 'Orders | Staff portal | Fidelity Life Assurance of Zimbabwe',
  [paths.portalCustomers]: 'Customers | Staff portal | Fidelity Life Assurance of Zimbabwe',
  [paths.portalProviders]: 'Providers | Staff portal | Fidelity Life Assurance of Zimbabwe',
  [paths.portalActivity]: 'Activity | Staff portal | Fidelity Life Assurance of Zimbabwe',
  [paths.portalMessaging]: 'Messaging | Staff portal | Fidelity Life Assurance of Zimbabwe',
  [paths.portalOperations]: 'Funeral operations | Staff portal | Fidelity Life Assurance of Zimbabwe',
  [paths.portalPolicyImport]: 'Policy import | Staff portal | Fidelity Life Assurance of Zimbabwe',
  [paths.portalFuneralCases]: 'Funeral cases | Staff portal | Fidelity Life Assurance of Zimbabwe',
  '/funeral-feedback': 'After-funeral survey | Fidelity Life Assurance of Zimbabwe',
  [paths.portalUsers]: 'Users and roles | Staff portal | Fidelity Life Assurance of Zimbabwe',
  [paths.portalConsent]: 'Consent register | Staff portal | Fidelity Life Assurance of Zimbabwe',
  [paths.consent]: 'Your privacy choices | Fidelity Life Assurance of Zimbabwe',
  [paths.consentUnsubscribe]: 'Stop adverts | Fidelity Life Assurance of Zimbabwe',
  [paths.accountPrivacy]: 'Your privacy | Fidelity Life Assurance of Zimbabwe',
  [paths.portalAudit]: 'Audit log | Staff portal | Fidelity Life Assurance of Zimbabwe',
  [paths.portalAssetsInventory]: 'Assets & inventory | Staff portal | Fidelity Life Assurance of Zimbabwe',
  [paths.portalFleet]: 'Fleet management | Staff portal | Fidelity Life Assurance of Zimbabwe',
  [paths.portalStaff]: 'Staff accounts | Staff portal | Fidelity Life Assurance of Zimbabwe',
  [paths.portalTasks]: 'My tasks | Staff portal | Fidelity Life Assurance of Zimbabwe',
  [paths.login]: 'Sign in | Fidelity Life Assurance of Zimbabwe',
  [paths.signup]: 'Create your account | Fidelity Life Assurance of Zimbabwe',
  [paths.account]: 'My account | Fidelity Life Assurance of Zimbabwe',
  [paths.accountPolicy]: 'My policy | Fidelity Life Assurance of Zimbabwe',
  [paths.accountRequests]: 'My requests | Fidelity Life Assurance of Zimbabwe',
  [paths.accountFuneralCases]: 'My funeral cases | Fidelity Life Assurance of Zimbabwe',
  [paths.accountMemorials]: 'Family history & memorials | Fidelity Life Assurance of Zimbabwe',
  [paths.accountMemorialNew]: 'Create a memorial | Fidelity Life Assurance of Zimbabwe',
  [paths.accountFamilyHistory]: 'Family history & family tree | Fidelity Life Assurance of Zimbabwe',
  [paths.accountFuneralRecords]: 'Digital funeral records | Fidelity Life Assurance of Zimbabwe',
  [paths.accountFuneralStreaming]: 'Live funeral coverage | Fidelity Life Assurance of Zimbabwe',
  [paths.accountExhumationCoverage]: 'Exhumation coverage (restricted) | Fidelity Life Assurance of Zimbabwe',
  [paths.accountChemaWallet]: 'Chema Wallet | Fidelity Life Assurance of Zimbabwe',
  [paths.accountEstate]: 'Estate support | Fidelity Life Assurance of Zimbabwe',
  [paths.accountAftercare]: 'Aftercare | Fidelity Life Assurance of Zimbabwe',
  [paths.accountAlerts]: 'Message alerts | Fidelity Life Assurance of Zimbabwe',
  [paths.accountProcession]: 'Funeral day | Fidelity Life Assurance of Zimbabwe',
  [paths.accountOrders]: 'My orders | Fidelity Life Assurance of Zimbabwe',
  [paths.accountProfile]: 'Profile | Fidelity Life Assurance of Zimbabwe',
  [paths.cemeteries]: 'Cemeteries & grave search | Fidelity Life Assurance of Zimbabwe',
  [paths.assistant]: 'Grief support assistant (demonstration) | Fidelity Life Assurance of Zimbabwe',
  [paths.digitalServices]: 'Digital Services | Fidelity Life Assurance of Zimbabwe',
  [paths.marketplace]: 'Marketplace | Fidelity Life Assurance of Zimbabwe',
  [paths.checkout]: 'Checkout | Fidelity Life Assurance of Zimbabwe',
}

export const NOT_FOUND_TITLE = 'Page not found | Fidelity Life Assurance of Zimbabwe'

/** Routes whose title depends on the page content; the page sets the precise title itself once it loads. */
const dynamicTitles: [prefix: string, title: string][] = [
  [`${paths.memorials}/`, 'In memory | Fidelity Life Assurance of Zimbabwe'],
  [`${paths.accountMemorials}/`, 'Edit memorial | Fidelity Life Assurance of Zimbabwe'],
  [`${paths.accountFuneralRecords}/`, 'Funeral record | Fidelity Life Assurance of Zimbabwe'],
  [`${paths.accountFuneralStreaming}/`, 'Funeral coverage | Fidelity Life Assurance of Zimbabwe'],
  [`${paths.accountExhumationCoverage}/`, 'Exhumation coverage | Fidelity Life Assurance of Zimbabwe'],
  [`${paths.accountChemaWallet}/`, 'Chema Wallet case | Fidelity Life Assurance of Zimbabwe'],
  [`${paths.contribute}/`, 'Send Chema contribution | Fidelity Life Assurance of Zimbabwe'],
  [`${paths.marketplace}/`, 'Marketplace | Fidelity Life Assurance of Zimbabwe'],
  [`${paths.accountOrders}/`, 'Order | Fidelity Life Assurance of Zimbabwe'],
]

export function titleFor(pathname: string): string {
  const exact = pageTitles[pathname]
  if (exact) return exact
  return dynamicTitles.find(([prefix]) => pathname.startsWith(prefix))?.[1] ?? NOT_FOUND_TITLE
}
