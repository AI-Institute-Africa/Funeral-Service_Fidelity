import { z } from 'zod'

export const assetStatusSchema = z.enum(['ACTIVE', 'MAINTENANCE', 'RETIRED'])
export const assetInspectionStatusSchema = z.enum([
  'PENDING_INSPECTION',
  'TESTING_IN_PROGRESS',
  'QUALITY_APPROVED',
  'REJECTED',
])
export const assetMaintenanceStatusSchema = z.enum(['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'OVERDUE'])
export const inventoryCategorySchema = z.enum(['COFFIN', 'OTHER'])
export const inventoryStatusSchema = z.enum(['ACTIVE', 'INACTIVE'])
const optionalDate = z.string().date().transform((value) => new Date(`${value}T00:00:00.000Z`)).nullable().optional()

export const assetInputSchema = z.object({
  assetCode: z.string().trim().min(2).max(100),
  name: z.string().trim().min(2).max(250),
  category: z.string().trim().min(2).max(50),
  status: assetStatusSchema.default('ACTIVE'),
  description: z.string().trim().max(2000).nullable().optional(),
  itemType: z.enum(['Asset', 'Inventory']).default('Asset'),
  department: z.string().trim().max(120).nullable().optional(),
  acquisitionDate: optionalDate,
  unitCost: z.number().min(0).max(1_000_000_000).default(0),
  acquisitionCost: z.number().min(0).max(1_000_000_000).default(0),
  usefulLifeYears: z.number().int().min(0).max(100).default(0),
  quantityExpected: z.number().int().min(0).max(1_000_000).nullable().optional(),
  quantityDelivered: z.number().int().min(0).max(1_000_000).default(0),
  supplierName: z.string().trim().max(250).nullable().optional(),
  deliveryNoteNumber: z.string().trim().max(120).nullable().optional(),
  invoiceNumber: z.string().trim().max(120).nullable().optional(),
  procurementReference: z.string().trim().max(120).nullable().optional(),
  inspectionStatus: assetInspectionStatusSchema.default('PENDING_INSPECTION'),
  technicianName: z.string().trim().max(120).nullable().optional(),
  inspectionDate: optionalDate,
  inspectionNotes: z.string().trim().max(2000).nullable().optional(),
  qualityTestPassed: z.boolean().default(false),
  approvalDocument1: z.string().trim().max(250).nullable().optional(),
  approvalDocument2: z.string().trim().max(250).nullable().optional(),
  approvalDocument3: z.string().trim().max(250).nullable().optional(),
  serialNumbers: z.array(z.string().trim().min(1).max(120)).max(1000).default([]),
})

export const assetUpdateSchema = assetInputSchema
  .omit({ serialNumbers: true })
  .partial()
  .refine((value) => Object.keys(value).length > 0)

export const inventoryInputSchema = z.object({
  itemCode: z.string().trim().min(2).max(100),
  name: z.string().trim().min(2).max(250),
  category: inventoryCategorySchema,
  unit: z.string().trim().min(1).max(30).default('each'),
  quantityOnHand: z.number().int().min(0).max(1_000_000),
  reorderLevel: z.number().int().min(0).max(1_000_000),
  status: inventoryStatusSchema.default('ACTIVE'),
  description: z.string().trim().max(2000).nullable().optional(),
  locationBin: z.string().trim().max(120).nullable().optional(),
  supplierName: z.string().trim().max(250).nullable().optional(),
  unitCost: z.number().min(0).max(1_000_000_000).default(0),
})

export const inventoryUpdateSchema = inventoryInputSchema
  .omit({ quantityOnHand: true })
  .partial()
  .refine((value) => Object.keys(value).length > 0)

export const goodsReceivedSchema = z.object({
  receivedAt: z.string().date().transform((value) => new Date(`${value}T00:00:00.000Z`)),
  goodsReceived: z.string().trim().min(2).max(250),
  supplier: z.string().trim().min(2).max(250),
  quantity: z.number().int().min(1).max(1_000_000),
  quantityExpected: z.number().int().min(1).max(1_000_000).optional(),
  purchaseOrder: z.string().trim().min(1).max(120),
  binLocation: z.string().trim().max(120).nullable().optional(),
  receiver: z.string().trim().min(2).max(120),
  checker: z.string().trim().min(2).max(120),
  crossReference: z.string().trim().max(120).nullable().optional(),
  remarks: z.string().trim().max(2000).nullable().optional(),
  inventoryItemId: z.string().uuid().nullable().optional(),
  assetId: z.string().uuid().nullable().optional(),
  serialNumbers: z.array(z.string().trim().min(1).max(120)).max(1000).default([]),
}).superRefine((value, context) => {
  if (Boolean(value.inventoryItemId) === Boolean(value.assetId)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'Select one inventory item or asset to receive.' })
  }
  if (value.quantityExpected !== undefined && value.quantityExpected < value.quantity) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['quantityExpected'], message: 'Expected quantity cannot be less than the quantity received.' })
  }
  if (value.assetId && value.serialNumbers.length > value.quantity) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['serialNumbers'], message: 'Serial number count cannot exceed the received quantity.' })
  }
})

export const issueSchema = z.object({
  issuedAt: z.string().date().transform((value) => new Date(`${value}T00:00:00.000Z`)),
  urgency: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).default('NORMAL'),
  targetDate: optionalDate,
  quantity: z.number().int().min(1).max(1_000_000),
  requestingLocation: z.string().trim().min(2).max(250),
  locationReference: z.string().trim().max(120).nullable().optional(),
  issuer: z.string().trim().min(2).max(120),
  receiverDetails: z.string().trim().min(2).max(250),
  remarks: z.string().trim().max(2000).nullable().optional(),
  inventoryItemId: z.string().uuid(),
  caseId: z.string().uuid().nullable().optional(),
})

export const stockAdjustmentSchema = z.object({
  occurredAt: z.string().date().transform((value) => new Date(`${value}T00:00:00.000Z`)),
  quantity: z.number().int().min(1).max(1_000_000),
  direction: z.enum(['INCREASE', 'DECREASE']),
  reason: z.string().trim().min(2).max(500),
})

export const maintenanceInputSchema = z.object({
  description: z.string().trim().min(2).max(1000),
  scheduledAt: z.string().date().transform((value) => new Date(`${value}T00:00:00.000Z`)),
  performedAt: optionalDate,
  cost: z.number().min(0).max(1_000_000_000).default(0),
  status: assetMaintenanceStatusSchema.default('SCHEDULED'),
  performedBy: z.string().trim().max(120).nullable().optional(),
})

export const custodyInputSchema = z.object({
  custodian: z.string().trim().min(2).max(120),
  issueDate: z.string().date().transform((value) => new Date(`${value}T00:00:00.000Z`)),
  returnDate: optionalDate,
  location: z.string().trim().max(250).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
})

export const assetDocumentSchema = z.object({
  documentType: z.string().trim().min(2).max(80),
  title: z.string().trim().min(2).max(250),
  reference: z.string().trim().max(250).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
})

export const caseResourceAssignmentSchema = z.object({
  driverName: z.string().trim().max(120).transform((value) => value || null),
  vehicleAssetId: z.string().uuid().nullable(),
  coffinInventoryItemId: z.string().uuid().nullable(),
}).superRefine((value, context) => {
  if (value.vehicleAssetId && !value.driverName) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['driverName'],
      message: 'Enter the assigned driver before selecting a vehicle.',
    })
  }
})
