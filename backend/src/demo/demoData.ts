/**
 * Made-up users and records shared by the throwaway local demo (`npm run demo`) and the hosted demo seed
 * (`npm run demo:seed`). Fabricated data only: nothing here is real.
 */
import { STAFF_ROLES, type StaffRoleName } from '../access/permissions'

/** Fixed so the web app's sample policy (frontend/src/features/account/policy-records.ts) is linked to Chipo. */
export const CHIPO_ID = '00000000-0000-4000-8000-00000000c41f'

export type Persona = { key: string; name: [string, string]; phone: string; title: string; roles: readonly StaffRoleName[] }

/** The persona with no staff roles is a customer. The first one is signed in automatically. */
export const PERSONAS: Persona[] = [
  { key: 'all', name: ['Demo', 'Everything'], phone: '+263700000000', title: 'All staff roles: every screen and action', roles: STAFF_ROLES },
  { key: 'admin', name: ['Ada', 'Admin'], phone: '+263700000001', title: 'Super admin: staff accounts, users and roles, audit log', roles: ['SUPER_ADMIN'] },
  { key: 'manager', name: ['Mary', 'Manager'], phone: '+263700000002', title: 'Branch manager: cases, and views of fleet, stock and finance', roles: ['BRANCH_MANAGER'] },
  { key: 'director', name: ['Dan', 'Director'], phone: '+263700000003', title: 'Funeral director: cases, tasks, vehicle and coffin allocation', roles: ['FUNERAL_DIRECTOR'] },
  { key: 'fleet', name: ['Fiona', 'Fleet'], phone: '+263700000004', title: 'Fleet manager: vehicles', roles: ['FLEET_MANAGER'] },
  { key: 'stores', name: ['Sam', 'Stores'], phone: '+263700000005', title: 'Stores clerk: stock and equipment', roles: ['STORES_CLERK'] },
  { key: 'finance', name: ['Faith', 'Finance'], phone: '+263700000006', title: 'Finance: orders', roles: ['FINANCE'] },
  { key: 'driver', name: ['Dumi', 'Driver'], phone: '+263700000007', title: 'Driver: My tasks', roles: ['DRIVER'] },
  { key: 'customer', name: ['Chipo', 'Customer'], phone: '+263700000008', title: 'Customer: account, orders and funeral cases', roles: [] },
]

export async function seed(): Promise<Map<string, string>> {
  const { prisma } = await import('../lib/prisma')
  const { createFuneralCaseTask } = await import('../cases/funeralTaskService')
  const ids = new Map<string, string>()

  for (const persona of PERSONAS) {
    const [firstName, lastName] = persona.name
    const user = await prisma.user.create({
      data: {
        ...(persona.key === 'customer' ? { id: CHIPO_ID } : {}),
        phoneNumber: persona.phone,
        isActive: true,
        ...(persona.roles.length
          ? {
              role: 'ADMIN',
              adminProfile: { create: { firstName, lastName, jobTitle: persona.title.split(':')[0] } },
              roleAssignments: { create: persona.roles.map((role) => ({ role })) },
            }
          : { role: 'CUSTOMER', customerProfile: { create: { firstName, lastName, phoneNumber: persona.phone } } }),
      },
    })
    ids.set(persona.key, user.id)
  }

  const funeralCase = await prisma.funeralCase.create({
    data: {
      reference: 'DEMO-0001',
      caseType: 'POLICY_COVERED',
      reporterUserId: ids.get('customer')!,
      reporterName: 'Chipo Customer',
      contactPhone: '+263700000008',
      deceasedName: 'Joseph Customer',
      dateOfDeath: new Date(Date.now() - 2 * DAY),
      serviceLocation: 'Harare',
      funeralAt: new Date(Date.now() + 5 * DAY),
      funeralLocation: 'Warren Hills Cemetery, Harare',
      requestedServices: ['Collection and transfer', 'Chapel service', 'Burial'],
    },
  })

  for (const [title, assignee] of [['Collect and transfer to the parlour', 'driver'], ['Confirm the chapel booking', 'director'], ['Check the family’s documents', 'all']]) {
    await createFuneralCaseTask({
      caseId: funeralCase.id,
      assignedStaffUserId: ids.get(assignee)!,
      createdByUserId: ids.get('director')!,
      title,
      priority: 'NORMAL',
    })
  }

  const cleared = {
    inspectionStatus: 'QUALITY_APPROVED' as const,
    qualityTestPassed: true,
    approvalDocument1: 'Demo inspection sheet',
    approvalDocument2: 'Demo road-worthiness',
    approvalDocument3: 'Demo insurance',
    isCleared: true,
  }
  await prisma.funeralAsset.create({ data: { assetCode: 'DEMO-VH-1', name: 'Hearse (demo)', category: 'Vehicle', ...cleared } })
  await prisma.funeralAsset.create({ data: { assetCode: 'DEMO-VH-2', name: 'Family bus (demo, awaiting inspection)', category: 'Vehicle' } })
  await prisma.funeralAsset.create({ data: { assetCode: 'DEMO-EQ-1', name: 'Lowering device (demo)', category: 'Equipment', ...cleared } })
  await prisma.funeralInventoryItem.create({ data: { itemCode: 'DEMO-CF-1', name: 'Oak coffin (demo)', category: 'COFFIN', quantityOnHand: 5, reorderLevel: 2 } })
  await prisma.funeralInventoryItem.create({ data: { itemCode: 'DEMO-ST-1', name: 'Candles, pack (demo)', category: 'OTHER', quantityOnHand: 1, reorderLevel: 10 } })

  await seedChipoRequestsAndOrders(ids.get('customer')!)
  return ids
}

const DAY = 24 * 60 * 60 * 1000
const ago = (ms: number) => new Date(Date.now() - ms).toISOString()

/** Requests and orders are kept in ./.data files; add Chipo's to the samples the app creates there. */
async function seedChipoRequestsAndOrders(userId: string) {
  const store = await import('../lib/fallbackPortalStore')
  const customer = { id: userId, name: 'Chipo Customer', phone: '+263700000008' }

  store.saveStoredRequests([
    ...store.listStoredRequests(),
    {
      id: 'AR-2001', reference: 'AR-2001', kind: 'bereavement', contactPreference: 'whatsapp', bestTimeToCall: 'Anytime',
      message: 'My father passed away at home. Please help with collection and the funeral arrangements.',
      status: 'in_progress', deceasedName: 'Joseph Customer', dateOfDeath: ago(2 * DAY).slice(0, 10), serviceLocation: 'Avondale, Harare',
      urgent: true, actions: ['assign', 'completed'],
      customer: { ...customer, policyNumber: 'FLA-600812', policyStatus: 'active' },
      assignedTo: 'Harare Funeral Care',
      assignment: { providerId: 'harare-funeral-care', providerName: 'Harare Funeral Care', status: 'accepted', assignedAt: ago(2 * DAY - 3_600_000), respondedAt: ago(2 * DAY - 7_200_000), note: 'Collection done; chapel booked.' },
      statusHistory: [
        { status: 'received', label: 'Received', at: ago(2 * DAY), note: 'Request submitted' },
        { status: 'assigned', label: 'Adviser assigned', at: ago(2 * DAY - 3_600_000), note: 'Assigned to Harare Funeral Care' },
        { status: 'in_progress', label: 'In progress', at: ago(DAY), note: 'Body collected and transferred to the parlour' },
      ],
      createdAt: ago(2 * DAY), updatedAt: ago(DAY),
    },
    {
      id: 'AR-2002', reference: 'AR-2002', kind: 'claim', contactPreference: 'call', bestTimeToCall: 'Morning',
      message: 'I would like to start the funeral claim on my father’s policy.',
      status: 'received', deceasedName: 'Joseph Customer', urgent: false, actions: ['assign'],
      customer: { ...customer, policyNumber: 'FLA-600812', policyStatus: 'active' },
      statusHistory: [{ status: 'received', label: 'Received', at: ago(DAY / 2), note: 'Request submitted' }],
      createdAt: ago(DAY / 2), updatedAt: ago(DAY / 2),
    },
    {
      id: 'AR-1987', reference: 'AR-1987', kind: 'general', contactPreference: 'sms',
      message: 'Please confirm my beneficiaries are up to date.',
      status: 'complete', urgent: false, actions: [], customer,
      statusHistory: [
        { status: 'received', label: 'Received', at: ago(40 * DAY), note: 'Request submitted' },
        { status: 'complete', label: 'Complete', at: ago(38 * DAY), note: 'Beneficiaries confirmed by phone' },
      ],
      createdAt: ago(40 * DAY), updatedAt: ago(38 * DAY),
    },
  ])

  const delivery = { recipientName: 'Chipo Customer', phone: customer.phone, town: 'Harare', address: '14 Lomagundi Road, Avondale, Harare' }
  store.saveStoredOrders([
    ...store.listStoredOrders(),
    {
      id: 'ORD-201', reference: 'FS-2001', status: 'in_progress', customer,
      lines: [{ itemId: 'wreath-package', title: 'Wreath & sympathy package', optionLabels: [], quantity: 2, unitPrice: 180, lineTotal: 360, personalisation: 'Rest well, Baba', provider: 'Msasa Florists' }],
      subtotal: 360, deliveryFee: 0, total: 360,
      delivery: { ...delivery, neededBy: new Date(Date.now() + 5 * DAY).toISOString().slice(0, 10), notes: 'Deliver to the chapel before 9am.' },
      payment: { method: 'ecocash', status: 'paid', reference: 'PAY-ECO-2001', amount: 360, paidAt: ago(DAY) },
      events: [{ at: ago(DAY), label: 'Order placed & paid via EcoCash' }, { at: ago(DAY / 3), label: 'Being prepared by the florist' }],
      inMemoryOf: 'Joseph Customer', scoped: false, shared: false, actions: ['delivered'], createdAt: ago(DAY),
    },
    {
      id: 'ORD-202', reference: 'FS-2002', status: 'awaiting_payment', customer,
      lines: [{ itemId: 'stationery-pack', title: 'Programme & stationery pack', optionLabels: [], quantity: 1, unitPrice: 260, lineTotal: 260, provider: 'Fine Print Zimbabwe' }],
      subtotal: 260, deliveryFee: 0, total: 260,
      delivery: { ...delivery, neededBy: new Date(Date.now() + 4 * DAY).toISOString().slice(0, 10) },
      payment: { method: 'ecocash', status: 'pending', reference: 'PAY-ECO-2002', amount: 260, ecocashNumber: customer.phone },
      events: [{ at: ago(DAY / 4), label: 'Order placed, waiting for payment' }],
      inMemoryOf: 'Joseph Customer', scoped: false, shared: false, actions: [], createdAt: ago(DAY / 4),
    },
    {
      id: 'ORD-180', reference: 'FS-1980', status: 'delivered', customer,
      lines: [{ itemId: 'granite-plaque', title: 'Granite remembrance plaque', optionLabels: [], quantity: 1, unitPrice: 420, lineTotal: 420, personalisation: 'Mai Chipo, forever loved', provider: 'Bulawayo Stone Works' }],
      subtotal: 420, deliveryFee: 0, total: 420,
      delivery: { ...delivery, neededBy: ago(60 * DAY).slice(0, 10) },
      payment: { method: 'ecocash', status: 'paid', reference: 'PAY-ECO-1980', amount: 420, paidAt: ago(75 * DAY) },
      events: [{ at: ago(75 * DAY), label: 'Order placed & paid via EcoCash' }, { at: ago(62 * DAY), label: 'Delivered' }],
      scoped: false, shared: false, actions: [], createdAt: ago(75 * DAY),
    },
  ])
}

/** Memorials live in the API's memory, so create Chipo's through the API once it is running. */
export async function seedChipoMemorial(userId: string, apiPort: number) {
  const { prisma } = await import('../lib/prisma')
  const { createSessionToken, SESSION_COOKIE } = await import('../middleware/session')
  const session = await prisma.session.create({ data: { userId, mfa: true, expiresAt: new Date(Date.now() + 60_000) } })
  const headers = {
    'Content-Type': 'application/json',
    Cookie: `${SESSION_COOKIE}=${createSessionToken({ userId, role: 'CUSTOMER', sid: session.id })}`,
  }
  const api = `http://127.0.0.1:${apiPort}/api/me/memorials`
  const created = await fetch(api, {
    method: 'POST', headers,
    body: JSON.stringify({ name: 'Joseph Customer', born: '1951-03-14', died: ago(2 * DAY).slice(0, 10), location: 'Harare', tagline: 'A gentle father who always had time for everyone.' }),
  })
  if (!created.ok) throw new Error(`Could not add Chipo’s memorial (${created.status})`)
  const { id } = (await created.json()) as { id: string }
  const updated = await fetch(`${api}/${id}`, {
    method: 'PATCH', headers,
    body: JSON.stringify({
      published: true,
      biography: 'Joseph was born in Murehwa and worked for thirty years as a railway engineer in Harare. He loved football, his garden and, above all, his grandchildren.\n\nHe is survived by his daughter Chipo, three grandchildren and a wide circle of friends.',
      timeline: [
        { id: 't1', year: 1951, title: 'Born in Murehwa' },
        { id: 't2', year: 1975, title: 'Joined National Railways of Zimbabwe' },
        { id: 't3', year: 1980, title: 'Married Ruth' },
        { id: 't4', year: 2011, title: 'Retired, and took up gardening' },
      ],
      service: { date: new Date(Date.now() + 5 * DAY).toISOString(), venue: 'Fidelity chapel, Harare', address: 'Harare', note: 'Burial at Warren Hills Cemetery' },
    }),
  })
  if (!updated.ok) throw new Error(`Could not publish Chipo’s memorial (${updated.status})`)
  await prisma.session.delete({ where: { id: session.id } })
}
