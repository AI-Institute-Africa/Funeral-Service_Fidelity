import { get, post, patch } from '@/lib/http'
import { ApiError } from '@/lib/api-error'
import type {
  OperationsState,
  FuneralCase,
  PolicyApplication,
  CatalogueItem,
  ExhumationCase,
  TokenCharge,
  AuditEntry,
} from './data'

type SavedOperationCase = Omit<FuneralCase, 'type'> & { caseType: FuneralCase['type'] }

function toFuneralCase({ caseType, ...saved }: SavedOperationCase): FuneralCase {
  return { ...saved, type: caseType }
}

export async function fetchOperationsState(): Promise<OperationsState> {
  const state = await get<Omit<OperationsState, 'cases'> & { cases: SavedOperationCase[] }>('/admin/operations/state')
  return { ...state, cases: state.cases.map(toFuneralCase) }
}

export async function createOperationsCase({ type, ...data }: Omit<FuneralCase, 'reference'>): Promise<FuneralCase> {
  const saved = await post<SavedOperationCase>('/admin/operations/cases', { ...data, caseType: type })
  if (saved?.id !== data.id || !saved.reference || saved.caseType !== type) {
    throw new ApiError(502, 'case_save_unconfirmed', 'The server response did not confirm this registration.')
  }
  return toFuneralCase(saved)
}

export type CaseEditRequest = Partial<Omit<FuneralCase, 'walletGoal'>> & {
  walletGoal?: FuneralCase['walletGoal'] | null
  expectedUpdatedAt: string
  auditId: string
  auditAction: string
  auditSummary: string
}

export async function updateOperationsCase(id: string, { type, ...data }: CaseEditRequest): Promise<FuneralCase> {
  const saved = await patch<SavedOperationCase>(`/admin/operations/cases/${encodeURIComponent(id)}`, { ...data, caseType: type })
  if (saved?.id !== id || !saved.reference || !saved.updatedAt || !saved.caseType) {
    throw new ApiError(502, 'case_edit_unconfirmed', 'The server response did not confirm the case update.')
  }
  return toFuneralCase(saved)
}

export async function createOperationsQuote(
  caseId: string,
  input: { requestId: string; lines: Array<{ catalogueItemId: string; quantity: number }>; notes: string },
): Promise<{ quote: FuneralCase['quotes'][number]; updatedAt: string }> {
  const saved = await post<{ quote: FuneralCase['quotes'][number]; updatedAt: string }>(
    `/admin/operations/cases/${encodeURIComponent(caseId)}/quotes`,
    input,
  )
  if (!saved?.quote?.id || !saved.quote.reference || !saved.updatedAt) {
    throw new ApiError(502, 'quote_save_unconfirmed', 'The server did not confirm the quotation save.')
  }
  return saved
}

export async function updateOperationsQuoteStatus(
  caseId: string,
  quoteId: string,
  status: FuneralCase['quotes'][number]['status'],
): Promise<{ quote: FuneralCase['quotes'][number]; updatedAt: string }> {
  const saved = await patch<{ quote: FuneralCase['quotes'][number]; updatedAt: string }>(
    `/admin/operations/cases/${encodeURIComponent(caseId)}/quotes/${encodeURIComponent(quoteId)}`,
    { status },
  )
  if (!saved?.quote?.id || !saved.updatedAt) {
    throw new ApiError(502, 'quote_update_unconfirmed', 'The server did not confirm the quotation update.')
  }
  return saved
}

export async function createOperationsInvoice(
  caseId: string,
  quoteId: string,
): Promise<{ quote: FuneralCase['quotes'][number]; updatedAt: string }> {
  const saved = await post<{ quote: FuneralCase['quotes'][number]; updatedAt: string }>(
    `/admin/operations/cases/${encodeURIComponent(caseId)}/quotes/${encodeURIComponent(quoteId)}/invoice`,
    {},
  )
  if (!saved?.quote?.invoiceReference || !saved.updatedAt) {
    throw new ApiError(502, 'invoice_save_unconfirmed', 'The server did not confirm the invoice.')
  }
  return saved
}

export async function createOperationsPolicy(data: Partial<PolicyApplication>): Promise<PolicyApplication> {
  return post<PolicyApplication>('/admin/operations/policies', data)
}

export async function updateOperationsPolicy(
  id: string,
  data: Partial<PolicyApplication> & { auditAction?: string; auditSummary?: string },
): Promise<PolicyApplication> {
  return patch<PolicyApplication>(`/admin/operations/policies/${encodeURIComponent(id)}`, data)
}

export async function saveCatalogueItem(data: Partial<CatalogueItem>): Promise<CatalogueItem> {
  return post<CatalogueItem>('/admin/operations/catalogue', data)
}

export async function saveExhumationCase(data: Partial<ExhumationCase>): Promise<ExhumationCase> {
  return post<ExhumationCase>('/admin/operations/exhumations', data)
}

export async function deleteExhumationCase(id: string): Promise<{ ok: boolean; id: string }> {
  // Using native fetch via relative url to proxy
  const res = await fetch(`/api/admin/operations/exhumations/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
  })
  return res.json()
}

export async function sendOperationsWhatsAppNotification(params: {
  phone: string
  kind: string
  payload?: Record<string, string | number | undefined>
  customMessage?: string
}): Promise<{ ok: boolean; message: string }> {
  return post<{ ok: boolean; message: string }>('/whatsapp/send-notification', params)
}

export async function saveTokenCharge(data: TokenCharge): Promise<TokenCharge> {
  return post<TokenCharge>('/admin/operations/token-charges', data)
}

export async function createAuditEntry(data: Partial<AuditEntry>): Promise<AuditEntry> {
  return post<AuditEntry>('/admin/operations/audit', data)
}

export async function resetOperationsState(): Promise<{ ok: boolean }> {
  return post<{ ok: boolean }>('/admin/operations/reset', {})
}
