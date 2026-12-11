import type { IconName } from '@/components/ui/Icon'
import type { Access, AccessAction, AccessModule } from '@/features/auth/access'
import { can } from '@/features/auth/access'
import { env } from '@/lib/env'
import { anchor, paths } from './routes'

export type NavLink = {
  label: string
  to: string
}

export const site = {
  name: 'Fidelity Life Assurance of Zimbabwe',
  footerName: 'Fidelity Life Assurance of Zimbabwe',
  logo: '/brand/logo.png',
  logoLight: '/brand/logo-light.png',
  mark: '/brand/mark.png',
  markLight: '/brand/mark-light.png',
  referAndEarnUrl: 'https://staffaffiliate.fidelitylife.co.zw/',
}

/** Fidelity Life Assurance of Zimbabwe's published contact details (fidelitylife.co.zw). */
export const contact = {
  address: ['Fidelity House', '66 Julius Nyerere Way', 'Harare, Zimbabwe'],
  phone: '+263 (242) 750927 - 34',
  phoneHref: 'tel:+263242750927',
  tollFree: '+263 8080835',
  tollFreeHref: 'tel:+2638080835',
  email: 'customercare@fidelitylife.co.zw',
}

export const primaryNav: NavLink[] = [
  { label: 'Services', to: anchor('services') },
  { label: 'Funeral Plans', to: anchor('plans') },
  { label: 'Get a quote', to: anchor('quote-form') },
  { label: 'AI chat', to: paths.assistant },
  ...(env.whatsappBusinessNumber ? [{
    label: 'WhatsApp chat',
    to: `https://wa.me/${env.whatsappBusinessNumber}?text=${encodeURIComponent('Hello Fidelity Life, I need funeral services support.')}`,
  }] : []),
  { label: 'Digital Services', to: paths.digitalServices },
  { label: 'Marketplace', to: paths.marketplace },
  { label: 'Memorials', to: anchor('memorials') },
]

export type AccountNavItem = NavLink & { icon: IconName; end?: boolean; activeSection?: OperationsSection }
export type AccountNavGroup = {
  label: string
  icon: IconName
  items: AccountNavItem[]
  currentTo?: string
}

const operationsSections = {
  dashboard: { label: 'Operations dashboard', icon: 'home' },
  cases: { label: 'Funeral cases', icon: 'archive' },
  policies: { label: 'Policy applications', icon: 'users' },
  exhumations: { label: 'Exhumations', icon: 'archive' },
  tokens: { label: 'Kuwana token charges', icon: 'wallet' },
  catalogue: { label: 'Services & products', icon: 'bag' },
  wallet: { label: 'Chema Wallet', icon: 'wallet' },
  finance: { label: 'Quotations & payments', icon: 'file' },
  reports: { label: 'Reports', icon: 'clock' },
  audit: { label: 'Audit log', icon: 'clock' },
} satisfies Record<string, Pick<AccountNavItem, 'label' | 'icon'>>

export type OperationsSection = keyof typeof operationsSections

export function readOperationsSection(search: URLSearchParams): OperationsSection {
  const section = search.get('section')
  return section && Object.hasOwn(operationsSections, section) ? section as OperationsSection : 'dashboard'
}

function operationsPath(section: OperationsSection) {
  return section === 'dashboard' ? paths.portalOperations : `${paths.portalOperations}?section=${section}`
}

export const accountNav: AccountNavItem[] = [
  { label: 'Overview', to: paths.account, icon: 'home', end: true },
  { label: 'My policy', to: paths.accountPolicy, icon: 'shield' },
  { label: 'Requests', to: paths.accountRequests, icon: 'chat' },
  { label: 'Funeral cases', to: paths.accountFuneralCases, icon: 'archive' },
  { label: 'Family History', to: paths.accountFamilyHistory, icon: 'users' },
  { label: 'Records', to: paths.accountFuneralRecords, icon: 'archive' },
  { label: 'Chema Wallet', to: paths.accountChemaWallet, icon: 'wallet' },
  { label: 'Refer & Earn', to: site.referAndEarnUrl, icon: 'users' },
  { label: 'Coverage', to: paths.accountFuneralStreaming, icon: 'video' },
  { label: 'Funeral day', to: paths.accountProcession, icon: 'map' },
  { label: 'Estate', to: paths.accountEstate, icon: 'file' },
  { label: 'Aftercare', to: paths.accountAftercare, icon: 'heart' },
  { label: 'Alerts', to: paths.accountAlerts, icon: 'chat' },
  { label: 'Privacy', to: paths.accountPrivacy, icon: 'shield' },
  { label: 'Orders', to: paths.accountOrders, icon: 'bag' },
  { label: 'Profile', to: paths.accountProfile, icon: 'user' },
]

/** Which permission shows each operations section. The server enforces the same rules on every request. */
const sectionPermission: Record<OperationsSection, [AccessModule, ...AccessAction[]]> = {
  dashboard: ['cases', 'view', 'limited', 'dashboard'],
  cases: ['cases', 'view', 'limited'],
  policies: ['contacts', 'view', 'edit'],
  exhumations: ['cases', 'view'],
  tokens: ['finance', 'view'],
  catalogue: ['stock', 'view', 'edit', 'limited'],
  wallet: ['finance', 'view'],
  finance: ['finance', 'view'],
  reports: ['cases', 'view', 'dashboard'],
  audit: ['admin', 'view'],
}

/** Who sees "My tasks", used by both the link and the route. 'own' covers drivers, who only have their own work. */
export const myTasksPermission: { module: AccessModule; actions: AccessAction[] } = { module: 'cases', actions: ['view', 'limited', 'own'] }

/**
 * The portal's navigation: what each kind of staff member gets. When `access` is given, links the person's
 * roles do not allow are left out (a stores clerk never sees Customers or Messaging).
 */
export function portalNav(role: 'admin' | 'staff' | 'provider', currentSection?: OperationsSection, access?: Access): Array<AccountNavItem | AccountNavGroup> {
  const allow = (module: AccessModule, ...actions: AccessAction[]) => !access || can(access, module, ...actions)
  const common: AccountNavItem[] = [
    { label: 'Overview', to: paths.provider, icon: 'home', end: true },
    ...(role === 'provider'
      ? [{ label: 'Assignments', to: paths.portalRequests, icon: 'chat' } as AccountNavItem]
      : role === 'admin'
        ? (allow('cases', 'view', 'limited') ? [{ label: 'Requests', to: paths.portalRequests, icon: 'chat' } as AccountNavItem] : [])
        : (allow('cases', 'view', 'limited') ? [{ label: 'Funeral cases', to: operationsPath('cases'), icon: 'archive' } as AccountNavItem] : [])),
    ...(role === 'provider' || (role === 'admin' && allow('finance', 'view')) ? [{ label: 'Orders', to: paths.portalOrders, icon: 'bag' } as AccountNavItem] : []),
  ]
  if (role === 'provider') return common
  const sections = (Object.keys(operationsSections) as OperationsSection[]).filter(
    (section) => section !== 'finance' && allow(...sectionPermission[section]),
  )
  const maybe = (show: boolean, item: AccountNavItem): AccountNavItem[] => (show ? [item] : [])
  return [
    ...common,
    ...maybe(allow('finance', 'view'), { label: 'Chema Wallet', to: paths.accountChemaWallet, icon: 'wallet' }),
    ...(sections.length === 0 ? [] : [{
      label: 'Funeral operations',
      icon: 'archive',
      items: sections.map((section) => ({ ...operationsSections[section], to: operationsPath(section) })),
      currentTo: currentSection && sections.includes(currentSection) ? operationsPath(currentSection) : undefined,
    } as AccountNavGroup]),
    ...maybe(
      allow('finance', 'view') && allow('cases', 'view', 'limited', 'dashboard'),
      { label: 'Quotations & payments', to: operationsPath('finance'), icon: 'file', activeSection: 'finance' },
    ),
    ...maybe(allow('cases', 'view'), { label: 'Funeral coordinator', to: paths.portalFuneralCases, icon: 'shield' }),
    ...maybe(allow('admin', 'view'), { label: 'Staff accounts', to: paths.portalStaff, icon: 'users' }),
    ...maybe(allow(myTasksPermission.module, ...myTasksPermission.actions), { label: 'My tasks', to: paths.portalTasks, icon: 'clock' }),
    ...maybe(allow('fleet', 'view', 'limited'), { label: 'Fleet management', to: paths.portalFleet, icon: 'truck' }),
    ...maybe(allow('fleet', 'view', 'limited'), { label: 'Assets & inventory', to: paths.portalAssetsInventory, icon: 'archive' }),
    ...maybe(allow('contacts', 'edit'), { label: 'Policy import', to: paths.portalPolicyImport, icon: 'download' }),
    ...maybe(allow('cases', 'view', 'limited'), { label: 'Activity', to: paths.portalActivity, icon: 'clock' }),
    ...maybe(allow('admin', 'edit'), { label: 'Messaging', to: paths.portalMessaging, icon: 'chat' }),
    ...maybe(allow('consent', 'view', 'dashboard'), { label: 'Consent register', to: paths.portalConsent, icon: 'shield' }),
    ...maybe(allow('admin', 'view'), { label: 'Users and roles', to: paths.portalUsers, icon: 'users' }),
    ...maybe(allow('admin', 'view'), { label: 'Audit log', to: paths.portalAudit, icon: 'clock' }),
  ]
}

export const footerColumns: { title: string; links: NavLink[] }[] = [
  {
    title: 'Explore',
    links: [
      { label: 'Services', to: anchor('services') },
      { label: 'Funeral Plans', to: anchor('plans') },
      { label: 'Digital Services', to: paths.digitalServices },
      { label: 'Remembrance', to: anchor('memorials') },
      { label: 'Cemeteries & grave search', to: paths.cemeteries },
      { label: 'Grief support assistant', to: paths.assistant },
      { label: 'Family History & Family Tree', to: paths.accountFamilyHistory },
      { label: 'Chema Wallet (Contributions & Payouts)', to: paths.accountChemaWallet },
      { label: 'Marketplace', to: paths.marketplace },
      { label: 'Vision, mission and values', to: paths.about },
    ],
  },
  {
    title: 'Support',
    links: [
      { label: 'Repatriation', to: anchor('diaspora') },
      { label: 'AI support', to: anchor('support') },
      { label: 'Funeral records & coverage', to: paths.accountFuneralRecords },
      { label: 'FAQs', to: anchor('faq') },
    ],
  },
  {
    title: 'Sample notice',
    links: [
      { label: 'Request a sample quote', to: anchor('quote-form') },
      { label: 'Sign in', to: paths.login },
      { label: 'My account', to: paths.account },
      { label: 'Demo prototype', to: anchor('top') },
    ],
  },
]
