import { get, patch, post, put } from '@/lib/http'

export type AssetInspectionStatus = 'PENDING_INSPECTION' | 'TESTING_IN_PROGRESS' | 'QUALITY_APPROVED' | 'REJECTED'
export type FuneralAssetStatus = 'ACTIVE' | 'MAINTENANCE' | 'RETIRED'

export type FuneralAssetRecord = {
  id: string
  assetCode: string
  name: string
  category: string
  itemType: 'Asset' | 'Inventory'
  status: FuneralAssetStatus
  description: string | null
  department: string | null
  acquisitionDate: string | null
  unitCost: string
  acquisitionCost: string
  usefulLifeYears: number
  quantityExpected: number | null
  quantityDelivered: number
  supplierName: string | null
  deliveryNoteNumber: string | null
  invoiceNumber: string | null
  procurementReference: string | null
  inspectionStatus: AssetInspectionStatus
  technicianName: string | null
  inspectionDate: string | null
  inspectionNotes: string | null
  qualityTestPassed: boolean
  approvalDocument1: string | null
  approvalDocument2: string | null
  approvalDocument3: string | null
  isCleared: boolean
  available: boolean
  assignedCaseReference: string | null
  assignedDriverName: string | null
  serialNumbers: Array<{ id: string; serialNumber: string; status: string; custodian: string | null; location: string | null }>
  maintenanceLogs: Array<{ id: string; description: string; scheduledAt: string; performedAt: string | null; cost: string; status: string; performedBy: string | null }>
  custodyHistory: Array<{ id: string; custodian: string; issueDate: string; returnDate: string | null; location: string | null; notes: string | null }>
  documents: Array<{ id: string; documentType: string; title: string; reference: string | null; notes: string | null; createdAt: string }>
}

export type FuneralInventoryRecord = {
  id: string
  itemCode: string
  name: string
  category: 'COFFIN' | 'OTHER'
  unit: string
  quantityOnHand: number
  reorderLevel: number
  status: 'ACTIVE' | 'INACTIVE'
  description: string | null
  locationBin: string | null
  supplierName: string | null
  unitCost: string
  available: number
  reservedQuantity: number
}

export type GoodsReceivedRecord = {
  id: string
  entryNumber: string
  receivedAt: string
  goodsReceived: string
  supplier: string
  quantity: number
  quantityExpected: number | null
  outstanding: number
  purchaseOrder: string
  binLocation: string | null
  receiver: string
  checker: string
  crossReference: string | null
  remarks: string | null
  asset: { name: string; assetCode: string } | null
  inventoryItem: { name: string; itemCode: string } | null
}

export type StockMovementRecord = {
  id: string
  movementType: 'RECEIPT' | 'ISSUE' | 'RESERVATION' | 'RELEASE' | 'ADJUSTMENT'
  quantity: number
  occurredAt: string
  reference: string | null
  fromTo: string | null
  remarks: string | null
  inventoryItem: { name: string; itemCode: string }
  funeralCase: { reference: string } | null
}

export type IssueRecord = {
  id: string
  entryNumber: string
  issuedAt: string
  urgency: string
  targetDate: string | null
  itemDescription: string
  quantity: number
  requestingLocation: string
  locationReference: string | null
  issuer: string
  receiverDetails: string
  remarks: string | null
  inventoryItem: { name: string; itemCode: string } | null
  funeralCase: { reference: string } | null
}

export type ResourceCatalog = {
  assets: FuneralAssetRecord[]
  inventory: FuneralInventoryRecord[]
  goodsReceived: GoodsReceivedRecord[]
  movements: StockMovementRecord[]
  issues: IssueRecord[]
}

export type CaseResources = {
  driverName: string | null
  vehicle: Pick<FuneralAssetRecord, 'id' | 'assetCode' | 'name' | 'category' | 'status'> | null
  coffin: Pick<FuneralInventoryRecord, 'id' | 'itemCode' | 'name' | 'category' | 'unit' | 'quantityOnHand' | 'reorderLevel' | 'status'> | null
} | null

export const getAdminResourceCatalog = () => get<ResourceCatalog>('/admin/resources')

export const createFuneralAsset = (input: {
  assetCode: string
  name: string
  category: string
  description?: string
  department?: string
  acquisitionDate?: string | null
  unitCost?: number
  acquisitionCost?: number
  usefulLifeYears?: number
  quantityExpected?: number | null
  quantityDelivered?: number
  supplierName?: string
  deliveryNoteNumber?: string
  invoiceNumber?: string
  procurementReference?: string
  serialNumbers?: string[]
}) => post<FuneralAssetRecord>('/admin/resources/assets', input)

export const updateFuneralAsset = (
  id: string,
  input: Partial<Pick<FuneralAssetRecord,
    | 'assetCode'
    | 'name'
    | 'category'
    | 'status'
    | 'description'
    | 'department'
    | 'acquisitionDate'
    | 'unitCost'
    | 'acquisitionCost'
    | 'usefulLifeYears'
    | 'quantityExpected'
    | 'quantityDelivered'
    | 'supplierName'
    | 'deliveryNoteNumber'
    | 'invoiceNumber'
    | 'procurementReference'
    | 'inspectionStatus'
    | 'technicianName'
    | 'inspectionDate'
    | 'inspectionNotes'
    | 'qualityTestPassed'
    | 'approvalDocument1'
    | 'approvalDocument2'
    | 'approvalDocument3'
  >>,
) => patch<FuneralAssetRecord>(`/admin/resources/assets/${encodeURIComponent(id)}`, input)

export const createFuneralInventoryItem = (input: {
  itemCode: string
  name: string
  category: FuneralInventoryRecord['category']
  unit: string
  quantityOnHand: number
  reorderLevel: number
  description?: string
  locationBin?: string
  supplierName?: string
  unitCost?: number
}) => post<FuneralInventoryRecord>('/admin/resources/inventory', input)

export const updateFuneralInventoryItem = (
  id: string,
  input: Partial<Pick<FuneralInventoryRecord, 'itemCode' | 'name' | 'category' | 'unit' | 'reorderLevel' | 'status' | 'description' | 'locationBin' | 'supplierName'>>,
) => patch<FuneralInventoryRecord>(`/admin/resources/inventory/${encodeURIComponent(id)}`, input)

export const receiveGoods = (input: {
  receivedAt: string
  goodsReceived: string
  supplier: string
  quantity: number
  quantityExpected?: number
  purchaseOrder: string
  binLocation?: string
  receiver: string
  checker: string
  crossReference?: string
  remarks?: string
  inventoryItemId?: string
  assetId?: string
  serialNumbers?: string[]
}) => post<GoodsReceivedRecord>('/admin/resources/goods-received', input)

export const issueInventory = (input: {
  issuedAt: string
  urgency: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT'
  targetDate?: string | null
  quantity: number
  requestingLocation: string
  locationReference?: string
  issuer: string
  receiverDetails: string
  remarks?: string
  inventoryItemId: string
  caseId?: string | null
}) => post<IssueRecord>('/admin/resources/issues', input)

export const adjustInventory = (
  itemId: string,
  input: { occurredAt: string; quantity: number; direction: 'INCREASE' | 'DECREASE'; reason: string },
) => post<FuneralInventoryRecord>(`/admin/resources/inventory/${encodeURIComponent(itemId)}/adjustments`, input)

export const addAssetMaintenance = (assetId: string, input: {
  description: string
  scheduledAt: string
  performedAt?: string | null
  cost: number
  status: 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'OVERDUE'
  performedBy?: string
}) => post(`/admin/resources/assets/${encodeURIComponent(assetId)}/maintenance`, input)

export const addAssetCustody = (assetId: string, input: {
  custodian: string
  issueDate: string
  returnDate?: string | null
  location?: string
  notes?: string
}) => post(`/admin/resources/assets/${encodeURIComponent(assetId)}/custody`, input)

export const addAssetDocument = (assetId: string, input: {
  documentType: string
  title: string
  reference?: string | null
  notes?: string | null
}) => post(`/admin/resources/assets/${encodeURIComponent(assetId)}/documents`, input)

export const updateCaseResources = (
  caseId: string,
  input: { driverName: string; vehicleAssetId: string | null; coffinInventoryItemId: string | null },
) => put<CaseResources>(`/admin/funeral-cases/${encodeURIComponent(caseId)}/resources`, input)
