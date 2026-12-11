import { Router } from 'express'
import { randomUUID } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { prisma } from '../lib/prisma'
import { listFallbackUsers, findFallbackUserById } from '../lib/fallbackUsers'
import {
  listStoredOrders,
  listStoredRequests,
  loadPersistedOpsState,
  savePersistedOpsState,
  saveStoredOrders,
  saveStoredRequests,
  type StoredOrder,
  type StoredRequest,
} from '../lib/fallbackPortalStore'
import { requireAdminSession } from '../middleware/session'
import { isOrderStatus, nextOrderStatuses, withOrderActions } from '../lib/orderStatus'
import { branchScope, branchWhere, hasPermission, inScope, requirePermission } from '../access/guards'
import { maskPersonalData } from '../access/maskMiddleware'
import { auditFromRequest } from '../audit/audit'
import { env } from '../config/env'
import { createWhatsAppFuneralGroup, notifyDual, sendWhatsAppAlert } from '../services/whatsappGateway'
import { dispatchWorkflowNotifications, KNOWN_STAFF } from '../services/multiChannelNotifier'
import { createSmsProvider } from '../alerts/providers/sms'
import { isFuneralSurveyReady, syncFuneralSurveySchedule } from '../cases/funeralSurvey'

const STAGE_TEMPLATES = [
  'Case intake and eligibility / payment path',
  'Body removal / collection coordination',
  'Transport to mortuary / overnight facility',
  'Post-mortem decision and outcome',
  'Burial order and police clearance',
  'Burial setup and equipment readiness',
  'Burial-day transport to gravesite',
  'Burial / service underway',
  'Burial completed',
  'Final settlement / reconciliation',
  'Case closed',
]

const EXHUMATION_REQUIREMENTS = [
  'Applicant identity and proof of relationship',
  'Original burial record or grave location confirmation',
  'Written consent from the landowner / cemetery authority',
  'Exhumation permit from the relevant authority',
  'Destination burial or reinterment arrangements',
]

const TOKEN_FEATURES = [
  { feature: 'exhumation', label: 'Exhumation service' },
  { feature: 'whatsapp-alerts', label: 'WhatsApp notifications' },
  { feature: 'llm-support', label: 'AI support assistant' },
  { feature: 'grave-map', label: 'Grave-map lookup' },
  { feature: 'flower-tribute', label: 'Virtual flower tribute' },
  { feature: 'biography-generation', label: 'Biography generation' },
  { feature: 'music-generation', label: 'Music generation' },
  { feature: 'video-generation', label: 'Video generation' },
  { feature: 'stream-replay', label: 'Funeral recording replay' },
]

function createCaseStages(caseType: 'cash-walk-in' | 'policy-covered' = 'cash-walk-in'): Array<{
  id: string
  label: string
  status: string
  assignedTo: string
  notes: string
  blocker: string
  actualAt?: string
  plannedAt?: string
  completedAt?: string
}> {
  const firstAction = caseType === 'cash-walk-in' ? 'Showroom quotation' : 'Claim and service forms completed'
  return [firstAction, ...STAGE_TEMPLATES].map((label, index) => ({
    id: `stage-${index + 1}`,
    label,
    status: 'not-started',
    assignedTo: '',
    notes: '',
    blocker: '',
  }))
}

const plusDays = (days: number) => {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return date.toISOString().slice(0, 10)
}

function nextQuotationReference(quotes: unknown[]): string {
  const highest = quotes.reduce<number>((current, value) => {
    if (!value || typeof value !== 'object' || !('reference' in value) || typeof value.reference !== 'string') return current
    const match = /^QUOTE-(\d+)$/.exec(value.reference)
    return match ? Math.max(current, Number(match[1])) : current
  }, 0)
  return `QUOTE-${String(highest + 1).padStart(4, '0')}`
}

function nextInvoiceReference(quotes: unknown[]): string {
  const highest = quotes.reduce<number>((current, value) => {
    if (!value || typeof value !== 'object' || !('invoiceReference' in value) || typeof value.invoiceReference !== 'string') return current
    const match = /^INV-(\d+)$/.exec(value.invoiceReference)
    return match ? Math.max(current, Number(match[1])) : current
  }, 0)
  return `INV-${String(highest + 1).padStart(4, '0')}`
}

const QUOTE_STATUS_TRANSITIONS: Record<string, string[]> = {
  draft: ['issued', 'revised'],
  issued: ['accepted', 'rejected', 'revised'],
  accepted: ['payment-pending', 'partially-paid', 'paid', 'adjustment-pending', 'revised'],
  rejected: [],
  revised: [],
  'payment-pending': ['partially-paid', 'paid', 'adjustment-pending', 'revised'],
  'partially-paid': ['paid', 'adjustment-pending', 'revised'],
  paid: ['reconciled', 'adjustment-pending'],
  'adjustment-pending': ['partially-paid', 'paid', 'reconciled', 'revised'],
  reconciled: [],
}

async function seedInitialOperationsData(): Promise<void> {
  const caseCount = await prisma.operationCase.count()
  if (caseCount > 0) return

  const now = new Date().toISOString()
  const sampleStages = createCaseStages()
  sampleStages[0] = { ...sampleStages[0], status: 'completed', actualAt: now, assignedTo: 'Operations coordinator' }
  sampleStages[1] = {
    ...sampleStages[1],
    status: 'in-progress',
    plannedAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    assignedTo: 'Operations team',
  }
  sampleStages[2] = { ...sampleStages[2], status: 'pending', assignedTo: 'Transport team' }

  await prisma.operationCase.create({
    data: {
      id: 'case-demo-0001',
      reference: 'CASE-CASH-0001',
      caseType: 'cash-walk-in',
      customerName: 'Tariro Demo',
      phone: '+263770000101',
      deceasedName: 'Kundai Demo',
      dateOfDeath: plusDays(-1),
      serviceLocation: 'Harare (sample)',
      branch: 'Harare',
      funeralAt: plusDays(2),
      funeralLocation: 'Borrowdale (sample)',
      coordinator: 'Operations team',
      priority: 'urgent',
      priorityReason: 'Sample case for workflow demonstration',
      status: 'in-progress',
      postMortem: 'pending',
      stages: sampleStages,
      checklist: [
        {
          id: 'item-demo-1',
          name: 'Hearse / transport',
          category: 'Transport',
          quantity: 1,
          status: 'assigned',
          assignedTo: 'Transport team',
          notes: '',
          createdAt: now,
        },
        {
          id: 'item-demo-2',
          name: 'Tent and seating',
          category: 'Equipment',
          quantity: 1,
          status: 'requested',
          assignedTo: '',
          notes: 'Sample request',
          createdAt: now,
        },
      ],
      documents: [{ id: 'doc-demo-1', type: 'Police clearance', status: 'missing', receivedBy: '', verifiedBy: '', notes: '' }],
      movements: [
        {
          id: 'mov-demo-1',
          leg: 'Collection to Mortuary',
          pickup: 'Harare Hospital',
          destination: 'Fidelity Mortuary',
          vehicle: 'FLA Hearse 01 (ABZ-4122)',
          driver: 'T. Moyo',
          status: 'in-progress',
          plannedAt: now,
          notes: 'Standard collection',
        },
      ],
      quotes: [
        {
          id: 'quote-demo-1',
          reference: 'Q-0001',
          status: 'accepted',
          lines: [
            { id: 'ql-1', description: 'Standard Hearse & Transport', amount: 350 },
            { id: 'ql-2', description: 'Tent (100-seater) and 100 Chairs', amount: 200 },
          ],
          currency: 'USD',
          createdAt: now,
          acceptedAt: now,
          notes: 'Agreed with family representative',
        },
      ],
      payments: [
        {
          id: 'pay-demo-1',
          amount: 250,
          currency: 'USD',
          channel: 'Cash',
          reference: 'REC-00192',
          status: 'confirmed',
          receivedAt: now,
          receivedBy: 'Fidelity Cashier',
          notes: 'Initial deposit paid at intake',
        },
      ],
      contributions: [
        {
          id: 'contrib-demo-1',
          contributorName: 'Farai Demo',
          contributorContact: '+263772111222',
          consentToContact: true,
          amount: 50,
          currency: 'USD',
          channel: 'EcoCash',
          reference: 'MP261120.1001.H12345',
          status: 'confirmed',
          contributedAt: now,
          recordedBy: 'Admin',
          confirmedBy: 'Admin',
          notes: 'Family contribution',
        },
      ],
      walletGoal: { amount: 600, currency: 'USD' },
      demo: true,
    },
  })

  await prisma.operationPolicy.create({
    data: {
      id: 'pol-demo-0001',
      reference: 'POL-APP-0001',
      customerName: 'Rutendo Sample',
      phone: '+263770000102',
      product: 'Fidelity Executive Funeral Plan',
      coveredMembers: ['Rutendo Sample (Self)', 'Tendai Sample (Spouse)'],
      status: 'under-review',
      checks: { identityVerified: true, documentsVerified: false, eligibilityConfirmed: false },
      responsibleStaff: 'Policy Team',
      notes: 'Customer submitted national ID copy; awaiting proof of residence.',
      demo: true,
    },
  })

  const catalogueDefaults = [
    { id: 'cat-1', name: 'Body removal & collection', category: 'Collection', description: 'Collection from hospital or residence', unit: 'service', active: true },
    { id: 'cat-2', name: 'Mortuary / overnight storage', category: 'Mortuary', description: 'Cold storage facility per night', unit: 'night', active: true },
    { id: 'cat-3', name: 'Coffin / casket selection', category: 'Equipment', description: 'Wood veneer or solid wood casket', unit: 'each', active: true },
    { id: 'cat-4', name: 'Hearse / procession transport', category: 'Transport', description: 'Standard or executive hearse vehicle', unit: 'trip', active: true },
    { id: 'cat-5', name: 'Tent (100 seater) & chairs', category: 'Equipment', description: 'Complete outdoor setup for memorial', unit: 'set', active: true },
    { id: 'cat-6', name: 'Mobile restrooms', category: 'Equipment', description: 'Sanitation unit for gravesite or home', unit: 'event', active: true },
    { id: 'cat-7', name: 'Burial programmes & printing', category: 'Stationery', description: 'Printed service order brochures', unit: 'set', active: true },
    { id: 'cat-8', name: 'Floral tributes & wreaths', category: 'Flowers', description: 'Fresh floral arrangements for casket and grave', unit: 'arrangement', active: true },
    { id: 'cat-9', name: 'Undertakers fees', category: 'Service', description: 'Undertaker service fee', unit: 'service', active: true },
    { id: 'cat-10', name: 'Embalming', category: 'Mortuary', description: 'Embalming service', unit: 'service', active: true },
    { id: 'cat-11', name: 'Mortuary / day', category: 'Mortuary', description: 'Cold-room storage charged per day', unit: 'day', active: true },
    { id: 'cat-12', name: 'Wash and dress (normal)', category: 'Mortuary', description: 'Preparation service', unit: 'service', active: true },
    { id: 'cat-13', name: 'Consultation', category: 'Service', description: 'Funeral consultation', unit: 'consultation', active: true },
    { id: 'cat-14', name: 'Infectious / decomposed body handling', category: 'Mortuary', description: 'Special handling service', unit: 'service', active: true },
    { id: 'cat-15', name: 'Bus hire', category: 'Transport', description: 'Passenger transport hire', unit: 'trip', active: true },
    { id: 'cat-16', name: 'Mourners tent hire', category: 'Equipment', description: 'Tent hire for mourners', unit: 'event', active: true },
    { id: 'cat-17', name: 'Chairs hire', category: 'Equipment', description: 'Chair hire', unit: 'chair', active: true },
    { id: 'cat-18', name: 'Lace', category: 'Equipment', description: 'Casket lace', unit: 'set', active: true },
    { id: 'cat-19', name: 'Chapel hire', category: 'Venue', description: 'Chapel hire', unit: 'service', active: true },
    { id: 'cat-20', name: 'Repatriation documentation', category: 'Documentation', description: 'Repatriation document processing', unit: 'case', active: true },
    { id: 'cat-21', name: 'Grave tent and lowering machine', category: 'Equipment', description: 'Graveside equipment', unit: 'service', active: true },
  ]
  for (const item of catalogueDefaults) {
    await prisma.operationCatalogueItem.create({ data: item })
  }

  await prisma.operationExhumation.create({
    data: {
      id: 'exh-demo-0001',
      reference: 'EXH-0001',
      customerName: 'Grace Munemo',
      phone: '+263774888999',
      deceasedName: 'Sekuru Munemo',
      address: 'Granville Cemetery, Plot 14-B',
      destinationAddress: 'Rural Homestead, Mutare',
      currency: 'USD',
      requestedAt: plusDays(21),
      status: 'awaiting-documents',
      permitReference: '',
      permitStatus: 'pending',
      requirements: EXHUMATION_REQUIREMENTS.map((name, index) => ({
        id: `exh-req-${index + 1}`,
        name,
        status: index === 0 ? 'verified' : 'pending',
        notes: index === 0 ? 'National ID and affidavit verified' : '',
      })),
      notes: 'Family wishes to re-inter deceased at ancestral rural grounds.',
      demo: true,
    },
  })

  for (const feature of TOKEN_FEATURES) {
    await prisma.operationTokenCharge.upsert({
      where: { feature: feature.feature },
      create: { feature: feature.feature, label: feature.label, enabled: false },
      update: {},
    })
  }

  await prisma.operationAuditEntry.create({
    data: {
      id: `audit-${randomUUID()}`,
      actor: 'System Admin',
      action: 'Seeded operations workspace',
      entity: 'Operations System',
      summary: 'Initial operational records and catalogue populated.',
      demo: true,
    },
  })
}

/**
 * Synchronize any intake cases submitted via /me/funeral-cases into OperationCase if not already present.
 */
async function syncCustomerCases(): Promise<void> {
  try {
    const rawCases = await prisma.funeralCase.findMany({
      include: { assignedStaff: { include: { adminProfile: true } }, branch: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    })

    for (const raw of rawCases) {
      if (raw.caseType !== 'POLICY_COVERED') continue
      const existing = await prisma.operationCase.findUnique({ where: { reference: raw.reference } })
      if (!existing) {
        const stages = createCaseStages('policy-covered')
        if (raw.status === 'ASSIGNED' || raw.status === 'IN_PROGRESS') {
          stages[0] = { ...stages[0], status: 'completed', actualAt: raw.createdAt.toISOString() }
        }
        const assignedName = raw.assignedStaff?.adminProfile
          ? `${raw.assignedStaff.adminProfile.firstName} ${raw.assignedStaff.adminProfile.lastName}`.trim()
          : ''

        await prisma.operationCase.create({
          data: {
            id: raw.id,
            reference: raw.reference,
            caseType: 'policy-covered',
            customerName: raw.reporterName,
            phone: raw.contactPhone,
            deceasedName: raw.deceasedName || 'Not specified',
            dateOfDeath: raw.dateOfDeath?.toISOString().slice(0, 10) || new Date().toISOString().slice(0, 10),
            serviceLocation: raw.serviceLocation || 'Harare',
            branch: raw.branch?.name ?? 'Harare',
            branchId: raw.branchId,
            funeralAt: raw.funeralAt?.toISOString() || null,
            funeralLocation: raw.funeralLocation || '',
            coordinator: assignedName,
            priority: 'standard',
            priorityReason: '',
            status: raw.status === 'ASSIGNED' ? 'in-progress' : raw.status === 'COMPLETED' ? 'completed' : 'new',
            policyReference: raw.policyNumber || null,
            intakeChannel: raw.applicationChannel || 'online',
            postMortem: 'pending',
            stages,
            checklist: (raw.requestedServices || []).map((name, i) => ({
              id: `item-req-${i + 1}`,
              name,
              category: 'General',
              quantity: 1,
              status: 'requested',
              assignedTo: assignedName,
              notes: 'Requested during customer intake',
              createdAt: raw.createdAt.toISOString(),
            })),
            documents: [
              { id: `doc-b-${raw.id}`, type: 'Burial order', status: 'missing', receivedBy: '', verifiedBy: '', notes: '' },
              { id: `doc-p-${raw.id}`, type: 'Police clearance', status: 'missing', receivedBy: '', verifiedBy: '', notes: '' },
            ],
            movements: [],
            operationalForms: [],
            quotes: [],
            payments: [],
            contributions: [],
            demo: false,
          },
        })
      }
    }
  } catch (err) {
    console.error('[syncCustomerCases error]', err)
  }
}

const createSeedOperationsStore = (): any => ({
  version: 2,
  cases: [
    {
      id: 'case-demo-0001',
      reference: 'CASE-CASH-0001',
      caseType: 'cash-walk-in',
      customerName: 'Tariro Demo',
      phone: '+263770000101',
      deceasedName: 'Kundai Demo',
      dateOfDeath: plusDays(-1),
      serviceLocation: 'Harare (sample)',
      branch: 'Harare',
      funeralAt: plusDays(2),
      funeralLocation: 'Borrowdale (sample)',
      coordinator: 'Operations team',
      priority: 'urgent',
      priorityReason: 'Sample case for workflow demonstration',
      status: 'in-progress',
      postMortem: 'pending',
      stages: createCaseStages(),
      checklist: [
        {
          id: 'item-demo-1',
          name: 'Hearse / transport',
          category: 'Transport',
          quantity: 1,
          status: 'assigned',
          assignedTo: 'Transport team',
          notes: '',
          createdAt: new Date().toISOString(),
        },
      ],
      documents: [{ id: 'doc-demo-1', type: 'Police clearance', status: 'missing', receivedBy: '', verifiedBy: '', notes: '' }],
      movements: [],
      operationalForms: [],
      quotes: [],
      payments: [],
      contributions: [],
      walletGoal: { amount: 600, currency: 'USD' },
      demo: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ],
  policies: [
    {
      id: 'pol-demo-0001',
      reference: 'POL-APP-0001',
      customerName: 'Rutendo Sample',
      phone: '+263770000102',
      product: 'Fidelity Executive Funeral Plan',
      coveredMembers: ['Rutendo Sample (Self)', 'Tendai Sample (Spouse)'],
      status: 'under-review',
      checks: { identityVerified: true, documentsVerified: false, eligibilityConfirmed: false },
      responsibleStaff: 'Policy Team',
      notes: 'Customer submitted national ID copy; awaiting proof of residence.',
      demo: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ],
  catalogue: [
    { id: 'cat-1', name: 'Body removal & collection', category: 'Collection', description: 'Collection from hospital or residence', active: true, createdAt: new Date().toISOString() },
    { id: 'cat-2', name: 'Mortuary / overnight storage', category: 'Mortuary', description: 'Cold storage facility per day', active: true, createdAt: new Date().toISOString() },
    { id: 'cat-3', name: 'Coffin / casket selection', category: 'Equipment', description: 'Wood veneer or solid wood casket', active: true, createdAt: new Date().toISOString() },
    { id: 'cat-4', name: 'Hearse / procession transport', category: 'Transport', description: 'Standard or executive hearse vehicle', active: true, createdAt: new Date().toISOString() },
    { id: 'cat-5', name: 'Tent (100 seater) & chairs', category: 'Equipment', description: 'Complete outdoor setup for memorial', active: true, createdAt: new Date().toISOString() },
    { id: 'cat-6', name: 'Mobile restrooms', category: 'Equipment', description: 'Sanitation unit for gravesite or home', active: true, createdAt: new Date().toISOString() },
    { id: 'cat-7', name: 'Burial programmes & printing', category: 'Stationery', description: 'Printed service order brochures', active: true, createdAt: new Date().toISOString() },
    { id: 'cat-8', name: 'Floral tributes & wreaths', category: 'Flowers', description: 'Fresh floral arrangements for casket and grave', active: true, createdAt: new Date().toISOString() },
  ],
  exhumations: [
    {
      id: 'exh-demo-0001',
      reference: 'EXH-2025-001',
      customerName: 'Tendai Moyo',
      phone: '+263772123456',
      deceasedName: 'Sekuru Moyo',
      address: 'Granville Cemetery (Mbudzi), Harare',
      destinationAddress: 'Zororo Memorial Park, Harare',
      currency: 'USD',
      requestedAt: new Date().toISOString().slice(0, 10),
      status: 'permits-in-progress',
      estimatedCost: 1200,
      quotedPrice: 1200,
      permitReference: 'HCC-EXH-2025-19',
      permitStatus: 'submitted',
      requirements: EXHUMATION_REQUIREMENTS.map((name, idx) => ({
        id: `req-${idx + 1}`,
        name,
        status: idx < 2 ? 'verified' : 'pending',
        notes: '',
      })),
      notes: 'Initial consultations done with Warren Hills & Zororo authorities.',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      demo: true,
    },
  ],
  tokenCharges: [
    { feature: 'exhumation', label: 'Exhumation service', amount: 50 },
    { feature: 'whatsapp-alerts', label: 'WhatsApp notifications', amount: 5 },
    { feature: 'llm-support', label: 'AI support assistant', amount: 2 },
    { feature: 'grave-map', label: 'Grave-map lookup', amount: 5 },
    { feature: 'flower-tribute', label: 'Virtual flower tribute', amount: 10 },
    { feature: 'biography-generation', label: 'Biography generation', amount: 15 },
    { feature: 'music-generation', label: 'Music generation', amount: 25 },
    { feature: 'video-generation', label: 'Video generation', amount: 30 },
    { feature: 'stream-replay', label: 'Funeral recording replay', amount: 10 },
  ],
  audit: [
    {
      id: 'aud-demo-1',
      at: new Date().toISOString(),
      actor: 'Admin',
      action: 'SYSTEM_STARTUP',
      summary: 'Fidelity Operations Workspace initialized',
    },
  ],
})

const inMemoryOperationsStore: any = loadPersistedOpsState(createSeedOperationsStore)
// Normalize legacy seed exhumations if an older operations.json is on disk
if (Array.isArray(inMemoryOperationsStore.exhumations)) {
  inMemoryOperationsStore.exhumations = inMemoryOperationsStore.exhumations.map((e: any) => ({
    ...e,
    address: e.address || e.originCemetery || 'Not entered',
    destinationAddress: e.destinationAddress || e.destinationCemetery || '',
    currency: e.currency || 'USD',
    requestedAt: e.requestedAt || (e.createdAt ? String(e.createdAt).slice(0, 10) : new Date().toISOString().slice(0, 10)),
    permitReference: e.permitReference ?? '',
    permitStatus: e.permitStatus || 'pending',
    requirements: Array.isArray(e.requirements)
      ? e.requirements
      : EXHUMATION_REQUIREMENTS.map((name, idx) => ({
          id: `req-${idx + 1}`,
          name,
          status: 'pending',
          notes: '',
        })),
  }))
}
export function createOperationsRouter(): Router {
  const router = Router()

  // All endpoints require admin session
  router.use(requireAdminSession)
  // Staff responses carry masked phone numbers; the logged reveal endpoint is the only way to see the real value.
  router.use(maskPersonalData)

  // GET /api/admin/operations/state
  router.get('/operations/state', requirePermission('cases', 'view', 'limited', 'dashboard'), async (req, res) => {
    try {
      await seedInitialOperationsData()
      await syncCustomerCases()

      const fullCases = hasPermission(req, 'cases', 'view')
      const limitedCases = fullCases || hasPermission(req, 'cases', 'limited')
      const scope = branchScope(req, 'cases', fullCases ? 'view' : 'limited')
      const seesPolicies = hasPermission(req, 'contacts', 'view') || hasPermission(req, 'contacts', 'edit')
      const [rawCases, policies, catalogue, exhumations, tokenCharges, audit] = await Promise.all([
        limitedCases ? prisma.operationCase.findMany({ where: branchWhere(scope), orderBy: { createdAt: 'desc' } }) : [],
        seesPolicies ? prisma.operationPolicy.findMany({ orderBy: { createdAt: 'desc' } }) : [],
        prisma.operationCatalogueItem.findMany({ orderBy: { createdAt: 'asc' } }),
        fullCases ? prisma.operationExhumation.findMany({ orderBy: { createdAt: 'desc' } }) : [],
        hasPermission(req, 'finance', 'view') ? prisma.operationTokenCharge.findMany({ orderBy: { feature: 'asc' } }) : [],
        hasPermission(req, 'admin', 'view') ? prisma.operationAuditEntry.findMany({ orderBy: { at: 'desc' }, take: 200 }) : [],
      ])
      // Limited roles see the programme of a case (who, when, where), not documents, payments or contributions.
      const cases = fullCases ? rawCases : rawCases.map((c) => ({
        ...c, phone: '', customerName: '', policyReference: null, stages: [], checklist: [], documents: [],
        quotes: [], payments: [], contributions: [], walletGoal: null,
      }))
      await auditFromRequest(req, { action: 'cases.list', entityType: 'operationCase', detail: { count: rawCases.length, level: fullCases ? 'full' : 'limited' } }).catch(() => {})

      res.json({
        version: 2,
        cases: cases.map((c) => ({
          ...c,
          createdAt: c.createdAt.toISOString(),
          updatedAt: c.updatedAt.toISOString(),
        })),
        policies: policies.map((p) => ({
          ...p,
          createdAt: p.createdAt.toISOString(),
          updatedAt: p.updatedAt.toISOString(),
        })),
        catalogue: catalogue.map((item) => ({
          ...item,
          price: item.price === null ? undefined : Number(item.price),
          createdAt: item.createdAt.toISOString(),
        })),
        exhumations: exhumations.map((e) => ({
          ...e,
          estimatedCost: e.estimatedCost ? Number(e.estimatedCost) : undefined,
          quotedPrice: e.quotedPrice ? Number(e.quotedPrice) : undefined,
          createdAt: e.createdAt.toISOString(),
          updatedAt: e.updatedAt.toISOString(),
        })),
        tokenCharges: tokenCharges.map((tc) => ({
          ...tc,
          amount: tc.amount ? Number(tc.amount) : undefined,
        })),
        audit: audit.map((a) => ({
          ...a,
          at: a.at.toISOString(),
        })),
      })
    } catch {
      res.status(503).json({ code: 'operations_unavailable', message: 'Shared operations records are currently unavailable.' })
    }
  })

  // POST /api/admin/operations/cases
  router.post('/operations/cases', requirePermission('cases', 'edit'), async (req, res) => {
    const body = req.body ?? {}
    const id = body.id || `case-${randomUUID()}`
    const caseType = body.caseType ?? body.type ?? 'cash-walk-in'
    const intake = {
      caseType,
      customerName: body.customerName,
      phone: body.phone ?? '',
      deceasedName: body.deceasedName,
      dateOfDeath: body.dateOfDeath,
      serviceLocation: body.serviceLocation,
      branch: body.branch || 'Harare',
      funeralAt: body.funeralAt || null,
      funeralLocation: body.funeralLocation || '',
      coordinator: body.coordinator || '',
      policyReference: body.policyReference || null,
    }
    if (
      typeof id !== 'string' ||
      (body.reference != null && typeof body.reference !== 'string') ||
      (caseType !== 'cash-walk-in' && caseType !== 'policy-covered') ||
      Object.values(intake).some((value) => value !== null && typeof value !== 'string') ||
      [intake.customerName, intake.deceasedName, intake.dateOfDeath, intake.serviceLocation].some((value) => typeof value !== 'string' || !value.trim())
    ) {
      res.status(422).json({ code: 'invalid_case', message: 'Check the required case details and try again.' })
      return
    }
    const matchesIntake = (saved: typeof intake) =>
      Object.entries(intake).every(([field, value]) => saved[field as keyof typeof intake] === value)

    try {
      const actor = req.sessionUser?.phoneNumber || 'Admin'
      const editScope = branchScope(req, 'cases', 'edit')
      const branchRow = await prisma.branch.findUnique({ where: { name: intake.branch }, select: { id: true } })
      // A branch-limited role can only open cases in its own branch; all-branch roles may use a branch that is not set up yet.
      if (!inScope(editScope, branchRow?.id ?? null)) {
        res.status(403).json({ code: 'forbidden', message: 'You can only register cases for your own branch.' })
        return
      }
      const branchId = branchRow?.id ?? null
      const existing = await prisma.operationCase.findUnique({ where: { id } })
      if (existing && !inScope(editScope, existing.branchId)) {
        res.status(404).json({ code: 'not_found', message: 'Operation case not found.' })
        return
      }
      if (existing) {
        if (!matchesIntake(existing)) {
          res.status(409).json({ code: 'registration_conflict', message: 'A case was already saved for this registration with different details. Open the existing case before making changes.' })
          return
        }
        res.json(existing)
        return
      }

      const prefix = caseType === 'cash-walk-in' ? 'CASE-CASH' : 'CASE-POLICY'
      const created = await prisma.$transaction(async (tx) => {
        const saved = await tx.operationCase.create({
          data: {
            ...intake,
            branchId,
            id,
            reference: body.reference || `${prefix}-${randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase()}`,
            priority: body.priority || 'standard',
            priorityReason: body.priorityReason || '',
            status: body.status || 'new',
            intakeChannel: body.intakeChannel || 'staff',
            postMortem: body.postMortem || 'pending',
            stages: body.stages || createCaseStages(caseType),
            checklist: body.checklist || [],
            documents: body.documents || [],
            movements: body.movements || [],
            operationalForms: body.operationalForms || [],
            quotes: body.quotes || [],
            payments: body.payments || [],
            contributions: body.contributions || [],
            walletGoal: body.walletGoal || Prisma.DbNull,
            demo: Boolean(body.demo),
          },
        })
        if (isFuneralSurveyReady(saved)) await syncFuneralSurveySchedule(tx, saved, saved.createdAt)
        await tx.operationAuditEntry.create({
          data: {
            id: `audit-${randomUUID()}`,
            actor,
            action: 'Created case',
            entity: saved.reference,
            summary: `${saved.caseType === 'cash-walk-in' ? 'Cash walk-in' : 'Policy-covered'} case opened.`,
            demo: saved.demo,
          },
        })
        return saved
      })

      // Automatic Multi-channel notifications for walk-in / new request
      if (created.phone) {
        void createWhatsAppFuneralGroup({
          caseReference: created.reference,
          deceasedName: created.deceasedName,
          customerName: created.customerName,
          familyPhone: created.phone,
        })

        void dispatchWorkflowNotifications({
          event: created.caseType === 'cash-walk-in' ? 'walkin_request' : 'customer_self_request',
          caseReference: created.reference,
          deceasedName: created.deceasedName,
          customer: {
            name: created.customerName,
            phone: created.phone,
          },
          assignedStaff: created.coordinator ? { name: created.coordinator } : undefined,
          notes: `Funeral case logged. Service location: ${created.serviceLocation || 'Harare'}.`,
        })

        if (created.coordinator) {
          void dispatchWorkflowNotifications({
            event: 'case_assigned',
            caseReference: created.reference,
            deceasedName: created.deceasedName,
            customer: {
              name: created.customerName,
              phone: created.phone,
            },
            assignedStaff: { name: created.coordinator },
            notes: 'Coordinator assigned at case intake.',
          })
        }
      }

      await auditFromRequest(req, { action: 'case.create', entityType: 'operationCase', entityId: created.id, detail: { reference: created.reference } }).catch(() => {})
      res.status(201).json(created)
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const saved = await prisma.operationCase.findUnique({ where: { id } }).catch(() => undefined)
        if (saved && matchesIntake(saved)) {
          res.json(saved)
          return
        }
        if (saved !== undefined) {
          res.status(409).json({ code: 'registration_conflict', message: 'This registration conflicts with a saved case. Check the case list before trying again.' })
          return
        }
      }
      res.status(503).json({ code: 'case_save_unavailable', message: 'The server could not confirm the case save. Please try again.' })
    }
  })

  // Create a server-priced, itemized quote from approved catalogue entries.
  router.post('/operations/cases/:id/quotes', requirePermission('cases', 'edit'), async (req, res) => {
    const caseId = typeof req.params.id === 'string' ? req.params.id : ''
    if (!caseId) {
      res.status(422).json({ code: 'invalid_case', message: 'A valid case identifier is required.' })
      return
    }
    const body = req.body ?? {}
    const requestId = body.requestId
    const requestedLines = body.lines
    const notes = typeof body.notes === 'string' ? body.notes.trim() : ''
    if (
      typeof requestId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId) ||
      !Array.isArray(requestedLines) ||
      requestedLines.length < 1 ||
      requestedLines.length > 40 ||
      requestedLines.some((line: unknown) =>
        !line ||
        typeof line !== 'object' ||
        !('catalogueItemId' in line) ||
        typeof line.catalogueItemId !== 'string' ||
        !line.catalogueItemId.trim() ||
        !('quantity' in line) ||
        typeof line.quantity !== 'number' ||
        !Number.isInteger(line.quantity) ||
        line.quantity < 1 ||
        line.quantity > 1000
      ) ||
      notes.length > 1000
    ) {
      res.status(422).json({ code: 'invalid_quote', message: 'Select one or more catalogue items and valid whole-number quantities.' })
      return
    }

    const itemIds = requestedLines.map((line: { catalogueItemId: string }) => line.catalogueItemId)
    if (new Set(itemIds).size !== itemIds.length) {
      res.status(422).json({ code: 'duplicate_quote_items', message: 'Each catalogue item can appear only once in a quotation.' })
      return
    }

    try {
      const existing = await prisma.operationCase.findUnique({ where: { id: caseId } })
      if (!existing) {
        res.status(404).json({ code: 'not_found', message: 'Operation case not found.' })
        return
      }
      const scope = branchScope(req, 'cases', 'edit')
      if (!inScope(scope, existing.branchId)) {
        res.status(404).json({ code: 'not_found', message: 'Operation case not found.' })
        return
      }
      const existingQuotes = Array.isArray(existing.quotes) ? existing.quotes : []
      const retriedQuote = existingQuotes.find((quote) =>
        Boolean(quote && typeof quote === 'object' && 'requestId' in quote && quote.requestId === requestId),
      )
      if (retriedQuote) {
        res.json({ quote: retriedQuote, updatedAt: existing.updatedAt.toISOString() })
        return
      }

      const catalogueItems = await prisma.operationCatalogueItem.findMany({
        where: { id: { in: itemIds }, active: true },
      })
      const byId = new Map(catalogueItems.map((item) => [item.id, item]))
      const missingOrUnpriced = requestedLines.some((line: { catalogueItemId: string }) => {
        const item = byId.get(line.catalogueItemId)
        return !item || item.price === null
      })
      if (missingOrUnpriced) {
        res.status(422).json({ code: 'unavailable_quote_item', message: 'Every item must be active and have a Fidelity-approved price before it can be quoted.' })
        return
      }

      const currencies = new Set(catalogueItems.map((item) => item.currency.toUpperCase()))
      if (currencies.size !== 1) {
        res.status(422).json({ code: 'mixed_quote_currency', message: 'A quotation must use items priced in a single currency.' })
        return
      }
      const currency = [...currencies][0]
      const lines = requestedLines.map((line: { catalogueItemId: string; quantity: number }) => {
        const item = byId.get(line.catalogueItemId)!
        const unitPrice = Number(item.price)
        const amount = Math.round((unitPrice * line.quantity + Number.EPSILON) * 100) / 100
        return {
          id: randomUUID(),
          catalogueItemId: item.id,
          description: item.name,
          quantity: line.quantity,
          unit: item.unit,
          unitPrice,
          amount,
        }
      })
      const quote = {
        id: randomUUID(),
        requestId,
        reference: nextQuotationReference(existingQuotes),
        status: 'draft',
        documentType: 'quotation',
        lines,
        currency,
        createdAt: new Date().toISOString(),
        notes,
      }
      const actor = req.sessionUser?.phoneNumber || 'Admin'
      const saved = await prisma.$transaction(async (tx) => {
        const write = await tx.operationCase.updateMany({
          where: { id: existing.id, updatedAt: existing.updatedAt },
          data: { quotes: [...existingQuotes, quote] },
        })
        if (write.count !== 1) return null
        await tx.operationAuditEntry.create({
          data: {
            id: `audit-${randomUUID()}`,
            actor,
            action: 'Created quotation',
            entity: existing.reference,
            summary: `${quote.reference} created for ${currency} ${lines.reduce((total, line) => total + line.amount, 0).toFixed(2)}.`,
            demo: existing.demo,
          },
        })
        return tx.operationCase.findUnique({ where: { id: existing.id } })
      })
      if (!saved) {
        const latest = await prisma.operationCase.findUnique({ where: { id: existing.id } })
        const concurrentQuote = Array.isArray(latest?.quotes)
          ? latest.quotes.find((entry) => Boolean(entry && typeof entry === 'object' && 'requestId' in entry && entry.requestId === requestId))
          : undefined
        if (concurrentQuote) {
          res.json({ quote: concurrentQuote, updatedAt: latest!.updatedAt.toISOString() })
          return
        }
        res.status(409).json({ code: 'case_edit_conflict', message: 'This case changed while the quotation was being created. Reload the case and try again.' })
        return
      }
      const savedQuote = Array.isArray(saved.quotes)
        ? saved.quotes.find((entry) => Boolean(entry && typeof entry === 'object' && 'requestId' in entry && entry.requestId === requestId))
        : undefined
      if (!savedQuote) {
        res.status(503).json({ code: 'quote_save_unconfirmed', message: 'The server could not confirm the quotation save.' })
        return
      }
      res.status(201).json({ quote: savedQuote, updatedAt: saved.updatedAt.toISOString() })
    } catch (error) {
      console.error('[operations] quote creation failed', error)
      res.status(503).json({ code: 'quote_save_unavailable', message: 'The quotation could not be saved. Check the connection and retry.' })
    }
  })

  router.patch('/operations/cases/:id/quotes/:quoteId', requirePermission('cases', 'edit'), async (req, res) => {
    const caseId = typeof req.params.id === 'string' ? req.params.id : ''
    const quoteId = typeof req.params.quoteId === 'string' ? req.params.quoteId : ''
    const status = req.body?.status
    if (!caseId || !quoteId || typeof status !== 'string' || !Object.hasOwn(QUOTE_STATUS_TRANSITIONS, status)) {
      res.status(422).json({ code: 'invalid_quote_status', message: 'Select a valid quotation status.' })
      return
    }

    try {
      const existing = await prisma.operationCase.findUnique({ where: { id: caseId } })
      if (!existing || !inScope(branchScope(req, 'cases', 'edit'), existing.branchId)) {
        res.status(404).json({ code: 'not_found', message: 'Funeral case not found.' })
        return
      }
      const quotes = Array.isArray(existing.quotes) ? existing.quotes : []
      const quoteIndex = quotes.findIndex((entry) => Boolean(entry && typeof entry === 'object' && 'id' in entry && entry.id === quoteId))
      if (quoteIndex < 0) {
        res.status(404).json({ code: 'quote_not_found', message: 'Quotation not found.' })
        return
      }
      const currentQuote = quotes[quoteIndex]
      if (!currentQuote || typeof currentQuote !== 'object' || !('status' in currentQuote) || typeof currentQuote.status !== 'string') {
        res.status(409).json({ code: 'invalid_saved_quote', message: 'The saved quotation is not in a valid state.' })
        return
      }
      if (currentQuote.status !== status && !QUOTE_STATUS_TRANSITIONS[currentQuote.status]?.includes(status)) {
        res.status(422).json({ code: 'invalid_quote_transition', message: 'That quotation status change is not allowed.' })
        return
      }
      if (currentQuote.status === status) {
        res.json({ quote: currentQuote, updatedAt: existing.updatedAt.toISOString() })
        return
      }
      const updatedQuote = {
        ...currentQuote,
        status,
        ...(status === 'issued' ? { issuedAt: new Date().toISOString() } : {}),
        ...(status === 'accepted' ? { acceptedAt: new Date().toISOString() } : {}),
      }
      const updatedQuotes = [...quotes]
      updatedQuotes[quoteIndex] = updatedQuote
      const actor = req.sessionUser?.phoneNumber || 'Admin'
      const saved = await prisma.$transaction(async (tx) => {
        const write = await tx.operationCase.updateMany({
          where: { id: existing.id, updatedAt: existing.updatedAt },
          data: { quotes: updatedQuotes },
        })
        if (write.count !== 1) return null
        await tx.operationAuditEntry.create({
          data: {
            id: `audit-${randomUUID()}`,
            actor,
            action: 'Updated quotation status',
            entity: existing.reference,
            summary: `${'reference' in currentQuote && typeof currentQuote.reference === 'string' ? currentQuote.reference : quoteId} changed from ${currentQuote.status} to ${status}.`,
            demo: existing.demo,
          },
        })
        return tx.operationCase.findUnique({ where: { id: existing.id } })
      })
      if (!saved) {
        res.status(409).json({ code: 'case_edit_conflict', message: 'This case changed while the quotation was being updated. Reload and try again.' })
        return
      }
      const savedQuote = Array.isArray(saved.quotes)
        ? saved.quotes.find((entry) => Boolean(entry && typeof entry === 'object' && 'id' in entry && entry.id === quoteId))
        : undefined
      if (!savedQuote) {
        res.status(503).json({ code: 'quote_update_unconfirmed', message: 'The server could not confirm the quotation update.' })
        return
      }
      res.json({ quote: savedQuote, updatedAt: saved.updatedAt.toISOString() })
    } catch (error) {
      console.error('[operations] quote status update failed', error)
      res.status(503).json({ code: 'quote_update_unavailable', message: 'The quotation status could not be updated.' })
    }
  })

  router.post('/operations/cases/:id/quotes/:quoteId/invoice', requirePermission('cases', 'edit'), async (req, res) => {
    const caseId = typeof req.params.id === 'string' ? req.params.id : ''
    const quoteId = typeof req.params.quoteId === 'string' ? req.params.quoteId : ''
    if (!caseId || !quoteId) {
      res.status(422).json({ code: 'invalid_invoice_request', message: 'A valid case and quotation are required.' })
      return
    }

    try {
      const existing = await prisma.operationCase.findUnique({ where: { id: caseId } })
      if (!existing || !inScope(branchScope(req, 'cases', 'edit'), existing.branchId)) {
        res.status(404).json({ code: 'not_found', message: 'Funeral case not found.' })
        return
      }
      const quotes = Array.isArray(existing.quotes) ? existing.quotes : []
      const quoteIndex = quotes.findIndex((entry) => Boolean(entry && typeof entry === 'object' && 'id' in entry && entry.id === quoteId))
      if (quoteIndex < 0) {
        res.status(404).json({ code: 'quote_not_found', message: 'Quotation not found.' })
        return
      }
      const currentQuote = quotes[quoteIndex]
      if (!currentQuote || typeof currentQuote !== 'object' || !('status' in currentQuote) || currentQuote.status !== 'accepted') {
        res.status(409).json({ code: 'quote_not_accepted', message: 'Only an accepted quotation can be invoiced.' })
        return
      }
      if ('invoiceReference' in currentQuote && typeof currentQuote.invoiceReference === 'string') {
        res.json({ quote: currentQuote, updatedAt: existing.updatedAt.toISOString() })
        return
      }
      const invoiceReference = nextInvoiceReference(quotes)
      const updatedQuote = {
        ...currentQuote,
        documentType: 'invoice',
        invoiceReference,
        invoicedAt: new Date().toISOString(),
      }
      const updatedQuotes = [...quotes]
      updatedQuotes[quoteIndex] = updatedQuote
      const actor = req.sessionUser?.phoneNumber || 'Admin'
      const saved = await prisma.$transaction(async (tx) => {
        const write = await tx.operationCase.updateMany({
          where: { id: existing.id, updatedAt: existing.updatedAt },
          data: { quotes: updatedQuotes },
        })
        if (write.count !== 1) return null
        await tx.operationAuditEntry.create({
          data: {
            id: `audit-${randomUUID()}`,
            actor,
            action: 'Issued invoice',
            entity: existing.reference,
            summary: `${invoiceReference} created from an accepted quotation.`,
            demo: existing.demo,
          },
        })
        return tx.operationCase.findUnique({ where: { id: existing.id } })
      })
      if (!saved) {
        res.status(409).json({ code: 'case_edit_conflict', message: 'This case changed while the invoice was being created. Reload and try again.' })
        return
      }
      const savedQuote = Array.isArray(saved.quotes)
        ? saved.quotes.find((entry) => Boolean(entry && typeof entry === 'object' && 'id' in entry && entry.id === quoteId))
        : undefined
      if (!savedQuote) {
        res.status(503).json({ code: 'invoice_save_unconfirmed', message: 'The server could not confirm the invoice.' })
        return
      }
      res.status(201).json({ quote: savedQuote, updatedAt: saved.updatedAt.toISOString() })
    } catch (error) {
      console.error('[operations] invoice creation failed', error)
      res.status(503).json({ code: 'invoice_save_unavailable', message: 'The invoice could not be created.' })
    }
  })

  // PUT & PATCH /api/admin/operations/cases/:id
  const handleUpdateCase = async (req: any, res: any, next: any) => {
    try {
      const { id } = req.params
      const body = req.body
      const actor = req.sessionUser?.phoneNumber || 'Admin'
      const auditId = typeof body.auditId === 'string' ? body.auditId : undefined

      const existing = await prisma.operationCase.findUnique({ where: { id } })
      if (!existing) {
        res.status(404).json({ code: 'not_found', message: 'Operation case not found.' })
        return
      }
      if (body.quotes !== undefined && JSON.stringify(body.quotes) !== JSON.stringify(existing.quotes)) {
        res.status(422).json({ code: 'quote_workflow_required', message: 'Use the quotation workflow to change quote status or create an invoice. Quote items and prices are immutable.' })
        return
      }
      const updateScope = branchScope(req, 'cases', 'edit')
      if (!inScope(updateScope, existing.branchId)) {
        res.status(404).json({ code: 'not_found', message: 'Operation case not found.' })
        return
      }
      let nextBranchId = existing.branchId
      if (typeof body.branch === 'string' && body.branch !== existing.branch) {
        const target = await prisma.branch.findUnique({ where: { name: body.branch }, select: { id: true } })
        if (!inScope(updateScope, target?.id ?? null)) {
          res.status(403).json({ code: 'forbidden', message: 'You cannot move a case to a branch you do not manage.' })
          return
        }
        nextBranchId = target?.id ?? null
      }
      if (auditId) {
        const receipt = await prisma.operationAuditEntry.findUnique({ where: { id: auditId } })
        if (receipt?.entity === existing.reference && receipt.action === body.auditAction && receipt.summary === body.auditSummary) {
          res.json(existing)
          return
        }
      }
      if (body.expectedUpdatedAt && body.expectedUpdatedAt !== existing.updatedAt.toISOString()) {
        res.status(409).json({ code: 'case_edit_conflict', message: 'This case changed since you opened it. Reload the workspace and review the latest case before editing again.' })
        return
      }

      const updated = await prisma.$transaction(async (tx) => {
        const saved = await tx.operationCase.update({
          where: { id, updatedAt: existing.updatedAt },
          data: {
            reference: body.reference ?? existing.reference,
            caseType: body.caseType ?? existing.caseType,
            customerName: body.customerName ?? existing.customerName,
            phone: body.phone ?? existing.phone,
            deceasedName: body.deceasedName ?? existing.deceasedName,
            dateOfDeath: body.dateOfDeath ?? existing.dateOfDeath,
            serviceLocation: body.serviceLocation ?? existing.serviceLocation,
            branch: body.branch ?? existing.branch,
            branchId: nextBranchId,
            funeralAt: body.funeralAt ?? existing.funeralAt,
            funeralLocation: body.funeralLocation ?? existing.funeralLocation,
            coordinator: body.coordinator ?? existing.coordinator,
            priority: body.priority ?? existing.priority,
            priorityReason: body.priorityReason ?? existing.priorityReason,
            closureReason: body.closureReason ?? existing.closureReason,
            status: body.status ?? existing.status,
            policyReference: body.policyReference ?? existing.policyReference,
            intakeChannel: body.intakeChannel ?? existing.intakeChannel,
            postMortem: body.postMortem ?? existing.postMortem,
            stages: body.stages ?? existing.stages,
            checklist: body.checklist ?? existing.checklist,
            documents: body.documents ?? existing.documents,
            movements: body.movements ?? existing.movements,
            operationalForms: body.operationalForms ?? existing.operationalForms,
            quotes: body.quotes ?? existing.quotes,
            payments: body.payments ?? existing.payments,
            contributions: body.contributions ?? existing.contributions,
            walletGoal: body.walletGoal === null ? Prisma.DbNull : body.walletGoal,
          },
        })

        const wasSurveyReady = isFuneralSurveyReady(existing)
        const isSurveyReady = isFuneralSurveyReady(saved)
        if (wasSurveyReady !== isSurveyReady || (isSurveyReady && existing.status !== saved.status)) {
          await syncFuneralSurveySchedule(tx, saved, saved.updatedAt)
        }

        if (body.auditAction && body.auditSummary) {
          await tx.operationAuditEntry.create({
            data: {
              id: auditId ?? `audit-${randomUUID()}`,
              actor,
              action: body.auditAction,
              entity: saved.reference,
              summary: body.auditSummary,
              demo: saved.demo,
            },
          })
        }
        return saved
      })

      // Multi-channel notification: check if coordinator changed or was newly assigned
      if (body.coordinator && body.coordinator !== existing.coordinator) {
        void dispatchWorkflowNotifications({
          event: 'case_assigned',
          caseReference: updated.reference,
          deceasedName: updated.deceasedName,
          customer: {
            name: updated.customerName,
            phone: updated.phone,
          },
          assignedStaff: { name: body.coordinator },
          notes: body.auditSummary || 'Assigned as Lead Case Coordinator.',
        })
      }

      // Multi-channel notification: check if any checklist task was assigned or re-assigned
      if (Array.isArray(body.checklist)) {
        const oldChecklist = (existing.checklist as any[]) || []
        for (const item of body.checklist) {
          if (item && item.assignedTo) {
            const oldItem = oldChecklist.find((o: any) => o.id === item.id)
            if (!oldItem || oldItem.assignedTo !== item.assignedTo) {
              void dispatchWorkflowNotifications({
                event: 'task_assigned',
                caseReference: updated.reference,
                deceasedName: updated.deceasedName,
                assignedStaff: { name: item.assignedTo },
                task: {
                  name: item.name || 'Checklist item',
                  category: item.category,
                  quantity: item.quantity,
                  notes: item.notes,
                },
              })
            }
          }
        }
      }

      // Multi-channel notification: check if any stage was assigned or re-assigned
      if (Array.isArray(body.stages)) {
        const oldStages = (existing.stages as any[]) || []
        for (const stage of body.stages) {
          if (stage && stage.assignedTo) {
            const oldStage = oldStages.find((o: any) => o.id === stage.id)
            if (!oldStage || oldStage.assignedTo !== stage.assignedTo) {
              void dispatchWorkflowNotifications({
                event: 'task_assigned',
                caseReference: updated.reference,
                deceasedName: updated.deceasedName,
                assignedStaff: { name: stage.assignedTo },
                task: {
                  name: `Stage: ${stage.label}`,
                  notes: stage.notes,
                  plannedAt: stage.plannedAt,
                },
              })
            }
          }
        }
      }

      res.json(updated)
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2025', 'P2002'].includes(error.code)) {
        const { auditId, auditAction, auditSummary } = req.body
        if (typeof auditId === 'string') {
          const replay = await Promise.all([
            prisma.operationCase.findUnique({ where: { id: req.params.id } }),
            prisma.operationAuditEntry.findUnique({ where: { id: auditId } }),
          ]).catch(() => undefined)
          const [saved, receipt] = replay ?? []
          if (saved && receipt?.entity === saved.reference && receipt.action === auditAction && receipt.summary === auditSummary) {
            res.json(saved)
            return
          }
        }
        res.status(409).json({ code: 'case_edit_conflict', message: 'This case changed since you opened it. Reload the workspace and review the latest case before editing again.' })
        return
      }
      res.status(503).json({ code: 'case_edit_unavailable', message: 'The server could not confirm the case update.' })
    }
  }
  router.put('/operations/cases/:id', requirePermission('cases', 'edit'), handleUpdateCase)
  router.patch('/operations/cases/:id', requirePermission('cases', 'edit'), handleUpdateCase)

  // POST /api/admin/operations/policies
  router.post('/operations/policies', requirePermission('contacts', 'edit'), async (req, res, next) => {
    try {
      const body = req.body
      const actor = req.sessionUser?.phoneNumber || 'Admin'
      const id = body.id || `policy-${randomUUID()}`

      const created = await prisma.operationPolicy.create({
        data: {
          id,
          reference: body.reference,
          customerName: body.customerName,
          phone: body.phone,
          product: body.product,
          coveredMembers: body.coveredMembers || [],
          requestedServices: body.requestedServices || [],
          applicationChannel: body.applicationChannel || 'staff',
          applicationLocation: body.applicationLocation || 'Branch',
          status: body.status || 'submitted',
          checks: body.checks || { identityVerified: false, documentsVerified: false, eligibilityConfirmed: false },
          effectiveDate: body.effectiveDate || null,
          responsibleStaff: body.responsibleStaff || actor,
          notes: body.notes || '',
          demo: Boolean(body.demo),
        },
      })

      await prisma.operationAuditEntry.create({
        data: {
          id: `audit-${randomUUID()}`,
          actor,
          action: 'Submitted policy application',
          entity: created.reference,
          summary: `Policy application created for ${created.customerName} (${created.product}).`,
          demo: created.demo,
        },
      })

      res.status(201).json(created)
    } catch {
      const body = req.body
      const now = new Date().toISOString()
      const created = {
        id: body.id || `case-${randomUUID()}`,
        reference: body.reference || `CASE-${Math.floor(1000 + Math.random() * 9000)}`,
        caseType: body.caseType || 'cash-walk-in',
        customerName: body.customerName || 'Walk-in Customer',
        phone: body.phone || '',
        deceasedName: body.deceasedName || 'Not specified',
        dateOfDeath: body.dateOfDeath || now.slice(0, 10),
        serviceLocation: body.serviceLocation || 'Harare',
        branch: body.branch || 'Harare',
        funeralAt: body.funeralAt || null,
        funeralLocation: body.funeralLocation || '',
        coordinator: body.coordinator || '',
        priority: body.priority || 'standard',
        priorityReason: body.priorityReason || '',
        status: body.status || 'new',
        policyReference: body.policyReference || null,
        intakeChannel: body.intakeChannel || 'staff',
        postMortem: body.postMortem || 'pending',
        stages: body.stages || createCaseStages(body.caseType === 'policy-covered' ? 'policy-covered' : 'cash-walk-in'),
        checklist: body.checklist || [],
        documents: body.documents || [],
        movements: body.movements || [],
        operationalForms: body.operationalForms || [],
        quotes: body.quotes || [],
        payments: body.payments || [],
        contributions: body.contributions || [],
        walletGoal: body.walletGoal || null,
        demo: Boolean(body.demo),
        createdAt: now,
        updatedAt: now,
      }
      inMemoryOperationsStore.cases = [created, ...(inMemoryOperationsStore.cases || [])]
      savePersistedOpsState(inMemoryOperationsStore)
      if (created.phone) {
        void createWhatsAppFuneralGroup({
          caseReference: created.reference,
          deceasedName: created.deceasedName,
          customerName: created.customerName,
          familyPhone: created.phone,
        })
        void dispatchWorkflowNotifications({
          event: created.caseType === 'cash-walk-in' ? 'walkin_request' : 'customer_self_request',
          caseReference: created.reference,
          deceasedName: created.deceasedName,
          customer: { name: created.customerName, phone: created.phone },
          assignedStaff: created.coordinator ? { name: created.coordinator } : undefined,
          notes: `Funeral case logged. Service location: ${created.serviceLocation || 'Harare'}.`,
        })
      }
      res.status(201).json(created)
    }
  })

  // PUT & PATCH /api/admin/operations/policies/:id
  const handleUpdatePolicy = async (req: any, res: any, next: any) => {
    try {
      const { id } = req.params
      const body = req.body
      const actor = req.sessionUser?.phoneNumber || 'Admin'

      const existing = await prisma.operationPolicy.findUnique({ where: { id } })
      if (!existing) {
        res.status(404).json({ code: 'not_found', message: 'Policy application not found.' })
        return
      }

      const updated = await prisma.operationPolicy.update({
        where: { id },
        data: {
          customerName: body.customerName ?? existing.customerName,
          phone: body.phone ?? existing.phone,
          product: body.product ?? existing.product,
          coveredMembers: body.coveredMembers ?? existing.coveredMembers,
          status: body.status ?? existing.status,
          checks: body.checks ?? existing.checks,
          effectiveDate: body.effectiveDate ?? existing.effectiveDate,
          responsibleStaff: body.responsibleStaff ?? existing.responsibleStaff,
          notes: body.notes ?? existing.notes,
        },
      })

      if (body.auditAction && body.auditSummary) {
        await prisma.operationAuditEntry.create({
          data: {
            id: `audit-${randomUUID()}`,
            actor,
            action: body.auditAction,
            entity: updated.reference,
            summary: body.auditSummary,
            demo: updated.demo,
          },
        })
      }

      res.json(updated)
    } catch {
      const { id } = req.params
      const body = req.body
      const cases = inMemoryOperationsStore.cases || []
      const idx = cases.findIndex((c: any) => c.id === id)
      if (idx === -1) {
        res.status(404).json({ code: 'not_found', message: 'Operation case not found.' })
        return
      }
      const existing = cases[idx]
      const updated = {
        ...existing,
        ...body,
        id: existing.id,
        updatedAt: new Date().toISOString(),
      }
      delete (updated as any).auditAction
      delete (updated as any).auditSummary
      cases[idx] = updated
      if (body.auditAction && body.auditSummary) {
        inMemoryOperationsStore.audit = [
          {
            id: `audit-${randomUUID()}`,
            at: new Date().toISOString(),
            actor: req.sessionUser?.phoneNumber || 'Admin',
            action: body.auditAction,
            entity: updated.reference,
            summary: body.auditSummary,
            demo: Boolean(updated.demo),
          },
          ...(inMemoryOperationsStore.audit || []),
        ].slice(0, 200)
      }
      savePersistedOpsState(inMemoryOperationsStore)
      res.json(updated)
    }
  }
  router.put('/operations/policies/:id', requirePermission('contacts', 'edit'), handleUpdatePolicy)
  router.patch('/operations/policies/:id', requirePermission('contacts', 'edit'), handleUpdatePolicy)

  // POST /api/admin/operations/catalogue
  router.post('/operations/catalogue', requirePermission('stock', 'edit'), async (req, res, next) => {
    const body = req.body ?? {}
    const priceProvided = Object.hasOwn(body, 'price')
    const price = body.price === null || body.price === '' ? null : Number(body.price)
    const currency = typeof body.currency === 'string' ? body.currency.trim().toUpperCase() : undefined
    const unit = typeof body.unit === 'string' ? body.unit.trim() : undefined
    if (
      typeof body.name !== 'string' ||
      !body.name.trim() ||
      typeof body.category !== 'string' ||
      !body.category.trim() ||
      (unit !== undefined && (!unit || unit.length > 40)) ||
      (priceProvided && price !== null && (!Number.isFinite(price) || price < 0)) ||
      (currency !== undefined && !/^[A-Z]{3}$/.test(currency))
    ) {
      res.status(422).json({ code: 'invalid_catalogue_item', message: 'Enter an item name and category, a valid unit, and an optional non-negative price with a three-letter currency.' })
      return
    }
    try {
      const id = body.id || `cat-${randomUUID()}`
      const item = await prisma.operationCatalogueItem.upsert({
        where: { id },
        create: {
          id,
          name: body.name,
          category: body.category,
          description: body.description || '',
          unit: unit ?? 'unit',
          price: priceProvided ? price : null,
          currency: currency ?? 'USD',
          active: body.active ?? true,
        },
        update: {
          name: body.name,
          category: body.category,
          description: body.description,
          unit,
          price: priceProvided ? price : undefined,
          currency,
          active: body.active,
        },
      })
      res.json({ ...item, price: item.price === null ? undefined : Number(item.price) })
    } catch {
      const id = body.id || `cat-${randomUUID()}`
      const list = inMemoryOperationsStore.catalogue || []
      const idx = list.findIndex((c: any) => c.id === id)
      const item = {
        id,
        name: body.name,
        category: body.category,
        description: body.description || '',
        unit: unit ?? (idx >= 0 ? list[idx].unit : 'unit'),
        price: priceProvided ? price : idx >= 0 ? list[idx].price : undefined,
        currency: currency ?? (idx >= 0 ? list[idx].currency : 'USD'),
        active: body.active ?? true,
        createdAt: idx >= 0 ? list[idx].createdAt : new Date().toISOString(),
      }
      if (idx >= 0) list[idx] = item
      else list.push(item)
      inMemoryOperationsStore.catalogue = list
      savePersistedOpsState(inMemoryOperationsStore)
      res.json(item)
    }
  })

  // POST /api/admin/operations/exhumations
  router.post('/operations/exhumations', requirePermission('cases', 'edit'), async (req, res, next) => {
    try {
      const body = req.body
      const id = body.id || `exh-${randomUUID()}`
      const exh = await prisma.operationExhumation.upsert({
        where: { id },
        create: {
          id,
          reference: body.reference || `EXH-${Math.floor(1000 + Math.random() * 9000)}`,
          customerName: body.customerName,
          phone: body.phone,
          deceasedName: body.deceasedName,
          address: body.address,
          destinationAddress: body.destinationAddress,
          currency: body.currency || 'USD',
          requestedAt: body.requestedAt || new Date().toISOString().slice(0, 10),
          status: body.status || 'new',
          estimatedCost: body.estimatedCost ? Number(body.estimatedCost) : null,
          quotedPrice: body.quotedPrice ? Number(body.quotedPrice) : null,
          permitReference: body.permitReference || '',
          permitStatus: body.permitStatus || 'pending',
          requirements: body.requirements || [],
          notes: body.notes || '',
          demo: Boolean(body.demo),
        },
        update: {
          customerName: body.customerName,
          phone: body.phone,
          deceasedName: body.deceasedName,
          address: body.address,
          destinationAddress: body.destinationAddress,
          requestedAt: body.requestedAt,
          status: body.status,
          estimatedCost: body.estimatedCost !== undefined ? (body.estimatedCost ? Number(body.estimatedCost) : null) : undefined,
          quotedPrice: body.quotedPrice !== undefined ? (body.quotedPrice ? Number(body.quotedPrice) : null) : undefined,
          permitReference: body.permitReference,
          permitStatus: body.permitStatus,
          requirements: body.requirements,
          notes: body.notes,
        },
      })

      if (exh.phone) {
        void notifyDual({
          customerPhone: exh.phone,
          kind: 'exhumation.received',
          payload: {
            reference: exh.reference,
            deceasedName: exh.deceasedName,
            address: exh.address,
            destinationAddress: exh.destinationAddress,
          },
          adminAlertKind: 'exhumation.received',
        })
      }

      res.json(exh)
    } catch {
      const body = req.body
      const id = body.id || `exh-${randomUUID()}`
      const now = new Date().toISOString()
      const list = inMemoryOperationsStore.exhumations || []
      const idx = list.findIndex((e: any) => e.id === id)
      const exh = {
        ...(idx >= 0 ? list[idx] : {}),
        ...body,
        id,
        reference: body.reference || (idx >= 0 ? list[idx].reference : `EXH-${Math.floor(1000 + Math.random() * 9000)}`),
        currency: body.currency || 'USD',
        requirements: Array.isArray(body.requirements) ? body.requirements : (idx >= 0 ? list[idx].requirements : []),
        createdAt: idx >= 0 ? list[idx].createdAt : now,
        updatedAt: now,
      }
      if (idx >= 0) list[idx] = exh
      else list.unshift(exh)
      inMemoryOperationsStore.exhumations = list
      savePersistedOpsState(inMemoryOperationsStore)
      res.json(exh)
    }
  })

  // DELETE /api/admin/operations/exhumations/:id
  router.delete('/operations/exhumations/:id', requirePermission('cases', 'edit'), async (req, res, next) => {
    try {
      const { id } = req.params
      await prisma.operationExhumation.delete({ where: { id: String(id) } })
      res.json({ ok: true, id })
    } catch {
      const { id } = req.params
      inMemoryOperationsStore.exhumations = (inMemoryOperationsStore.exhumations || []).filter((e: any) => e.id !== id)
      savePersistedOpsState(inMemoryOperationsStore)
      res.json({ ok: true, id })
    }
  })

  // POST /api/admin/operations/token-charges
  router.post('/operations/token-charges', requirePermission('finance', 'edit'), async (req, res, next) => {
    try {
      const { feature, enabled, amount } = req.body
      const tc = await prisma.operationTokenCharge.upsert({
        where: { feature },
        create: {
          feature,
          label: req.body.label || feature,
          enabled: Boolean(enabled),
          amount: amount ? Number(amount) : null,
        },
        update: {
          enabled: Boolean(enabled),
          amount: amount ? Number(amount) : null,
        },
      })
      res.json(tc)
    } catch {
      const { feature, enabled, amount } = req.body
      const list = inMemoryOperationsStore.tokenCharges || []
      const idx = list.findIndex((t: any) => t.feature === feature)
      const tc = { feature, label: req.body.label || (idx >= 0 ? list[idx].label : feature), enabled: Boolean(enabled), amount: amount ? Number(amount) : undefined }
      if (idx >= 0) list[idx] = tc
      else list.push(tc)
      inMemoryOperationsStore.tokenCharges = list
      savePersistedOpsState(inMemoryOperationsStore)
      res.json(tc)
    }
  })

  // POST /api/admin/operations/audit
  // The actor is always the signed-in user; the browser cannot write an entry in someone else's name.
  router.post('/operations/audit', requirePermission('cases', 'edit'), async (req, res, next) => {
    try {
      const { action, entity, summary, demo } = req.body ?? {}
      if (typeof action !== 'string' || typeof entity !== 'string' || typeof summary !== 'string') {
        res.status(422).json({ code: 'validation_failed', message: 'Action, entity and summary are required.' })
        return
      }
      const entry = await prisma.operationAuditEntry.create({
        data: { id: `audit-${randomUUID()}`, actor: req.sessionUser?.phoneNumber || 'Staff', action, entity, summary, demo: Boolean(demo) },
      })
      await auditFromRequest(req, { action: 'ops.note', entityType: 'operations', entityId: entry.id, detail: { action, entity } })
      res.status(201).json(entry)
    } catch (error) {
      next(error)
    }
  })

  // POST /api/admin/operations/reset
  router.post('/operations/reset', requirePermission('admin', 'approve'), async (req, res, next) => {
    if (env.isProduction) {
      res.status(403).json({ code: 'forbidden', message: 'The demo reset is disabled in production.' })
      return
    }
    try {
      await auditFromRequest(req, { action: 'ops.reset', entityType: 'operations' })
      await prisma.operationAuditEntry.deleteMany({})
      await prisma.operationCase.deleteMany({})
      await prisma.operationPolicy.deleteMany({})
      await prisma.operationCatalogueItem.deleteMany({})
      await prisma.operationExhumation.deleteMany({})
      await prisma.operationTokenCharge.deleteMany({})
      await seedInitialOperationsData()
      res.json({ ok: true, message: 'Operations workspace reset to default demo seed.' })
    } catch (error) {
      next(error)
    }
  })

  // GET /api/admin/overview
  router.get('/overview', requirePermission('cases', 'view', 'limited', 'dashboard'), async (_req, res) => {
    try {
      let openCasesCount = 3
      let urgentCount = 1
      try {
        const cases = await prisma.operationCase.findMany({ select: { priority: true, status: true } })
        if (cases.length > 0) {
          urgentCount = cases.filter((c) => c.priority === 'urgent' && c.status !== 'completed' && c.status !== 'closed').length
          openCasesCount = cases.filter((c) => c.status !== 'completed' && c.status !== 'closed').length
        }
      } catch {
        // DB fallback
      }

      res.json({
        stats: [
          { id: 'urgent', label: 'Urgent requests', value: Math.max(1, urgentCount), tone: 'alert', hint: 'Action needed' },
          { id: 'open-requests', label: 'Open requests', value: Math.max(3, openCasesCount), hint: 'Awaiting action' },
          { id: 'active-orders', label: 'Active orders', value: 8, hint: 'Fulfillment in progress' },
          { id: 'revenue', label: 'Earned this month', value: 14250, money: true, tone: 'good' },
        ],
        attention: [
          {
            id: 'att-1',
            label: 'Assistance request: Repatriation & Burial',
            detail: 'Rutendo Moyo · Borrowdale, Harare · Assigned to Harare Funeral Care',
            tone: 'alert',
            target: { page: 'requests', id: 'AR-1049' },
          },
          {
            id: 'att-2',
            label: 'Cash Funeral Case: Urgent Removal',
            detail: 'Tariro Demo · Harare Hospital · Coordinator assigned',
            tone: 'warning',
            target: { page: 'requests', id: 'case-demo-0001' },
          },
        ],
        ordersByStatus: [
          { status: 'paid', count: 4 },
          { status: 'in_progress', count: 3 },
          { status: 'delivered', count: 6 },
          { status: 'awaiting_payment', count: 1 },
        ],
        requestsOpen: Math.max(3, openCasesCount),
      })
    } catch {
      res.json({
        stats: [
          { id: 'urgent', label: 'Urgent requests', value: 1, tone: 'alert' },
          { id: 'open-requests', label: 'Open requests', value: 3 },
          { id: 'active-orders', label: 'Active orders', value: 6 },
          { id: 'revenue', label: 'Earned this month', value: 12500, money: true, tone: 'good' },
        ],
        attention: [],
        ordersByStatus: [],
        requestsOpen: 3,
      })
    }
  })

  // GET /api/admin/requests
  router.get('/requests', requirePermission('cases', 'view', 'limited'), async (req, res) => {
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : undefined
    const all = listStoredRequests()
    res.json(statusFilter ? all.filter((r) => r.status === statusFilter) : all)
  })

  // POST /api/admin/requests
  router.post('/requests', requirePermission('cases', 'edit'), async (req, res) => {
    const body = req.body || {}
    const customerName = String(body.customerName || '').trim()
    if (!customerName) {
      res.status(422).json({ code: 'validation_failed', message: 'Customer name is required.' })
      return
    }
    const now = new Date().toISOString()
    const rawKind = String(body.kind || 'general')
    const kind: StoredRequest['kind'] =
      rawKind === 'bereavement' || rawKind === 'funeral_support' || rawKind === 'repatriation'
        ? 'bereavement'
        : rawKind === 'exhumation'
          ? 'exhumation'
          : rawKind === 'claim'
            ? 'claim'
            : 'general'
    const ref = String(body.reference || `AR-${Math.floor(1051 + Math.random() * 8900)}`)
    const created: StoredRequest = {
      id: ref,
      reference: ref,
      kind,
      contactPreference: (body.contactPreference || 'whatsapp') as StoredRequest['contactPreference'],
      message: String(body.message || '').trim() || 'Urgent assistance request logged by administrator.',
      status: 'received',
      urgent: true,
      actions: ['assign'],
      customer: {
        id: `u-${Date.now().toString(36)}`,
        name: customerName,
        phone: String(body.phone || '').trim(),
        email: String(body.email || '').trim() || undefined,
      },
      statusHistory: [
        { status: 'received', label: 'Received', at: now, note: 'Logged by administrator' },
      ],
      createdAt: now,
      updatedAt: now,
    }
    const all = listStoredRequests()
    all.unshift(created)
    saveStoredRequests(all)
    res.status(201).json(created)
  })

  // POST /api/admin/requests/:id/assignment
  router.post('/requests/:id/assignment', requirePermission('cases', 'edit'), async (req, res) => {
    const { id } = req.params
    const providerId = String(req.body?.providerId || '').trim()
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : undefined
    if (!providerId) {
      res.status(422).json({ code: 'validation_failed', message: 'Choose a Fidelity Staff member.' })
      return
    }
    const staff = KNOWN_STAFF.find((s) => s.id === providerId || s.name.toLowerCase() === providerId.toLowerCase())
    const providerNames: Record<string, string> = {
      'harare-funeral-care': 'Harare Funeral Care',
      'bulawayo-memorial': 'Bulawayo Memorial & Cremations',
    }
    const providerName = staff?.name || providerNames[providerId]
    if (!providerName) {
      res.status(422).json({ code: 'validation_failed', message: 'Selected staff member or provider was not found.' })
      return
    }
    const all = listStoredRequests()
    const idx = all.findIndex((r) => r.id === id)
    if (idx === -1) {
      res.status(404).json({ code: 'not_found', message: 'Request not found.' })
      return
    }
    const now = new Date().toISOString()
    const current = all[idx]
    const updated: StoredRequest = {
      ...current,
      status: 'assigned',
      assignedTo: providerName,
      assignment: {
        providerId,
        providerName,
        status: 'assigned',
        assignedAt: now,
        ...(note ? { note } : {}),
      },
      actions: ['assign', 'accepted', 'declined', 'completed'],
      statusHistory: [
        ...(current.statusHistory || []),
        { status: 'assigned', label: 'Adviser assigned', at: now, note: `Assigned to ${providerName}` },
      ],
      updatedAt: now,
    }
    all[idx] = updated
    saveStoredRequests(all)

    void dispatchWorkflowNotifications({
      event: 'case_assigned',
      caseReference: updated.reference,
      deceasedName: updated.deceasedName,
      customer: updated.customer.phone
        ? {
            name: updated.customer.name,
            phone: updated.customer.phone,
            email: updated.customer.email,
            contactPreference: updated.contactPreference,
          }
        : undefined,
      assignedStaff: {
        name: providerName,
        phone: staff?.phone,
        email: staff?.email,
      },
      notes: note,
    })

    res.json(updated)
  })

  // PATCH /api/admin/requests/:id/assignment
  router.patch('/requests/:id/assignment', requirePermission('cases', 'edit'), async (req, res) => {
    const { id } = req.params
    const action = String(req.body?.status || '') as 'accepted' | 'declined' | 'completed'
    if (!['accepted', 'declined', 'completed'].includes(action)) {
      res.status(422).json({ code: 'validation_failed', message: 'Invalid assignment status.' })
      return
    }
    const all = listStoredRequests()
    const idx = all.findIndex((r) => r.id === id)
    if (idx === -1) {
      res.status(404).json({ code: 'not_found', message: 'Request not found.' })
      return
    }
    const now = new Date().toISOString()
    const current = all[idx]
    const nextStatus: StoredRequest['status'] =
      action === 'accepted' ? 'in_progress' : action === 'completed' ? 'complete' : 'received'
    const nextLabel =
      action === 'accepted' ? 'In progress' : action === 'completed' ? 'Complete' : 'Received'
    const updated: StoredRequest = {
      ...current,
      status: nextStatus,
      assignment: current.assignment
        ? { ...current.assignment, status: action, respondedAt: now }
        : undefined,
      actions: action === 'completed' ? [] : action === 'accepted' ? ['assign', 'completed'] : ['assign'],
      statusHistory: [
        ...(current.statusHistory || []),
        {
          status: nextStatus,
          label: nextLabel,
          at: now,
          note: `${current.assignment?.providerName || 'Fidelity Operations'} marked ${action}`,
        },
      ],
      updatedAt: now,
    }
    all[idx] = updated
    saveStoredRequests(all)
    res.json(updated)
  })

  // GET /api/admin/orders
  router.get('/orders', requirePermission('finance', 'view'), async (req, res) => {
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : undefined
    const all = listStoredOrders()
    res.json((statusFilter ? all.filter((o) => o.status === statusFilter) : all).map(withOrderActions))
  })

  // POST /api/admin/orders (walk-in order)
  router.post('/orders', requirePermission('finance', 'edit'), async (req, res) => {
    const body = req.body || {}
    const customerName = String(body.customerName || '').trim()
    const product = String(body.product || '').trim()
    if (!customerName || !product) {
      res.status(422).json({ code: 'validation_failed', message: 'Customer name and product are required.' })
      return
    }
    const amount = Math.max(0, Number(body.amount) || 0)
    const phone = String(body.phone || '').trim()
    const method = String(body.paymentMethod || 'cash')
    const notes = String(body.notes || '').trim()
    const now = new Date().toISOString()
    const id = `ORD-${Date.now().toString(36).toUpperCase()}`
    const reference = `FS-${Math.floor(1050 + Math.random() * 8900)}`
    const order: StoredOrder = {
      id,
      reference,
      status: 'paid',
      customer: { id: `u-${Date.now().toString(36)}`, name: customerName, phone: phone || 'Walk-in' },
      lines: [
        {
          itemId: `walkin-${Date.now().toString(36)}`,
          title: product,
          optionLabels: ['Walk-in order'],
          quantity: 1,
          unitPrice: amount,
          lineTotal: amount,
          ...(notes ? { personalisation: notes } : {}),
          provider: 'Fidelity Operations Desk',
        },
      ],
      subtotal: amount,
      deliveryFee: 0,
      total: amount,
      delivery: {
        recipientName: customerName,
        phone: phone || 'Walk-in',
        town: 'Harare',
        address: notes || 'Branch walk-in pickup',
        neededBy: now.slice(0, 10),
        ...(notes ? { notes } : {}),
      },
      payment: {
        method,
        status: 'paid',
        reference: `PAY-WALKIN-${Math.floor(1000 + Math.random() * 9000)}`,
        amount,
        paidAt: now,
      },
      events: [{ at: now, label: `Walk-in order recorded (${method.toUpperCase()})` }],
      scoped: false,
      shared: false,
      actions: nextOrderStatuses('paid'),
      createdAt: now,
    }
    const all = listStoredOrders()
    all.unshift(order)
    saveStoredOrders(all)

    if (phone && phone.startsWith('+')) {
      const smsProvider = createSmsProvider()
      void smsProvider.send(phone, `Fidelity Life: Walk-in order ${reference} for ${product} ($${amount.toFixed(2)}) confirmed. Thank you.`).catch(() => {})
      void sendWhatsAppAlert(phone, 'custom', {
        customMessage: `🌿 *Fidelity Life Assurance — Walk-in Order Confirmed*\n\nReference: *${reference}*\nCustomer: *${customerName}*\nItem: *${product}*\nAmount: *$${amount.toFixed(2)}* (${method.toUpperCase()})\n\nThank you for trusting Fidelity Life Assurance.`,
      })
    }

    res.status(201).json(withOrderActions(order))
  })

  // PATCH /api/admin/orders/:id
  router.patch('/orders/:id', requirePermission('finance', 'edit'), async (req, res) => {
    const { id } = req.params
    const nextStatus: unknown = req.body?.status
    if (!isOrderStatus(nextStatus)) {
      res.status(422).json({ code: 'validation_failed', message: 'Choose an order status.' })
      return
    }
    const all = listStoredOrders()
    const idx = all.findIndex((o) => o.id === id)
    if (idx === -1) {
      res.status(404).json({ code: 'not_found', message: 'Order not found.' })
      return
    }
    const current = all[idx]
    if (!nextOrderStatuses(current.status).includes(nextStatus)) {
      res.status(409).json({ code: 'invalid_transition', message: 'The order cannot move to that status from where it is now.' })
      return
    }
    const updated: StoredOrder = {
      ...current,
      status: nextStatus,
      events: [...current.events, { at: new Date().toISOString(), label: `Status updated to ${nextStatus}` }],
      actions: nextOrderStatuses(nextStatus),
    }
    all[idx] = updated
    saveStoredOrders(all)
    res.json(updated)
  })

  // GET /api/admin/customers
  router.get('/customers', requirePermission('contacts', 'view', 'limited'), async (_req, res) => {
    const requests = listStoredRequests()
    const orders = listStoredOrders()
    const users = listFallbackUsers()
    const byId = new Map<string, any>()

    for (const u of users) {
      const userReqs = requests.filter((r) => r.customer.id === u.id || (u.phone && r.customer.phone === u.phone))
      const userOrds = orders.filter((o) => o.customer.id === u.id || (u.phone && o.customer.phone === u.phone))
      byId.set(u.id, {
        id: u.id,
        name: u.name,
        phone: u.phone,
        email: u.email,
        policyNumber: u.id === 'u-moyo' ? 'FLA-POL-8821' : undefined,
        policyStatus: u.id === 'u-moyo' ? 'active' : undefined,
        requestCount: userReqs.length,
        openRequests: userReqs.filter((r) => r.status !== 'complete' && r.status !== 'cancelled').length,
        orderCount: userOrds.length,
        memorialCount: u.id === 'u-moyo' ? 1 : 0,
        totalSpend: userOrds.reduce((sum, o) => sum + (o.total || 0), 0),
      })
    }

    if (!byId.has('u-munemo')) {
      byId.set('u-munemo', {
        id: 'u-munemo',
        name: 'Grace Munemo',
        phone: '+263774888999',
        requestCount: 1,
        openRequests: 1,
        orderCount: 1,
        memorialCount: 0,
        totalSpend: 1650,
      })
    }

    res.json(Array.from(byId.values()))
  })

  // GET /api/admin/customers/:id
  router.get('/customers/:id', requirePermission('contacts', 'view', 'limited'), async (req, res) => {
    const { id } = req.params
    const user = findFallbackUserById(String(id))
    const requests = listStoredRequests().filter((r) => r.customer.id === id || (user?.phone && r.customer.phone === user.phone))
    const orders = listStoredOrders().filter((o) => o.customer.id === id || (user?.phone && o.customer.phone === user.phone))
    if (!user && id !== 'u-munemo') {
      res.status(404).json({ code: 'not_found', message: 'Customer not found.' })
      return
    }
    const base = user
      ? { id: user.id, name: user.name, phone: user.phone, email: user.email }
      : { id: 'u-munemo', name: 'Grace Munemo', phone: '+263774888999' }
    res.json({
      ...base,
      requestCount: requests.length,
      openRequests: requests.filter((r) => r.status !== 'complete' && r.status !== 'cancelled').length,
      orderCount: orders.length,
      memorialCount: 0,
      totalSpend: orders.reduce((sum, o) => sum + (o.total || 0), 0),
      requests,
      orders: orders.map(withOrderActions),
      memorials: [],
    })
  })

  // GET /api/admin/providers
  // There is no provider register yet (CR-07 fleet adds one); the API no longer invents sample providers.
  router.get('/providers', requirePermission('fleet', 'view', 'limited'), (_req, res) => {
    res.json([])
  })

  // GET /api/admin/activity
  router.get('/activity', requirePermission('cases', 'view', 'limited'), async (_req, res, next) => {
    try {
      const entries = await prisma.operationAuditEntry.findMany({ orderBy: { at: 'desc' }, take: 50 })
      res.json(entries.map((e) => ({
        id: e.id,
        at: e.at.toISOString(),
        actorName: e.actor,
        actorRole: 'staff',
        action: e.action,
        entityType: 'case',
        entityRef: e.entity,
        summary: e.summary,
      })))
    } catch (error) {
      next(error)
    }
  })

  return router
}
