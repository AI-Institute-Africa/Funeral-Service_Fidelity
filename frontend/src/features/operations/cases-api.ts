import { get, patch, post } from '@/lib/http'
import { env } from '@/lib/env'
import { findPolicyByNumber } from '@/features/account'
import type { CaseStage } from './data'
import type { CaseResources } from './resource-api'

export type CaseDocumentRecord = {
  id: string
  type: 'BURIAL_ORDER' | 'POLICE_CLEARANCE'
  fileName: string
  status: 'RECEIVED' | 'VERIFIED'
  uploadedAt: string
}

export type TrackingEventRecord = {
  id: string
  label: string
  detail: string
  status: 'completed' | 'in_progress' | 'pending'
  at: string | null
}

export type LivestreamCoverage = {
  requestedAt: string
  approvedAt: string | null
  liveAt: string | null
  endedAt: string | null
  noticeSentAt: string | null
}

export type CoordinatorLivestream = LivestreamCoverage & {
  relayConfigured: boolean
  publishingConfigured: boolean
  groupReady: boolean
  feedPrepared: boolean
  publishing: boolean
  publishError: string | null
  noticeError: string | null
}

export type CaseTaskStatus = 'ASSIGNED' | 'IN_PROGRESS' | 'COMPLETED' | 'BLOCKED'

export type CaseTaskSummary = {
  id: string
  code: string
  title: string
  status: CaseTaskStatus
  dueAt: string | null
  completedAt: string | null
  updatedAt: string
  description?: string | null
  priority?: 'NORMAL' | 'HIGH' | 'URGENT'
  createdAt?: string
  assignedTo?: { id: string; name: string; jobTitle?: string | null; phoneNumber: string | null }
  updates?: {
    id: string
    status: CaseTaskStatus
    source: string
    note: string | null
    createdAt: string
    author: string
  }[]
}

export type CaseTaskRecord = CaseTaskSummary & {
  caseId: string
  caseReference: string
  description: string | null
  priority: 'NORMAL' | 'HIGH' | 'URGENT'
  createdAt: string
  assignedTo: { id: string; name: string; jobTitle?: string | null; phoneNumber: string | null }
  updates: {
    id: string
    status: CaseTaskStatus
    source: string
    note: string | null
    createdAt: string
    author: string
  }[]
}

export type TaskNotification = {
  staff: { status: 'sent' | 'failed' | 'skipped'; detail?: string }
  group: { status: 'sent' | 'failed' | 'skipped'; detail?: string }
}

export type FuneralCaseRecord = {
  id: string
  reference: string
  caseType: 'POLICY_COVERED' | 'WALK_IN_COVERAGE'
  status: string
  reporterName: string
  contactPhone: string
  deceasedName: string | null
  dateOfDeath: string | null
  serviceLocation: string | null
  funeralAt: string | null
  funeralLocation: string | null
  requestedPlan: string | null
  applicationChannel: string | null
  applicationLocation: string | null
  requestedServices: string[]
  policyNumber: string | null
  coverageReviewStatus: string
  createdAt: string
  assignedStaff: { id: string; name: string; phoneNumber: string | null } | null
  coordinator?: string
  stages?: CaseStage[]
  documents?: CaseDocumentRecord[]
  trackingEvents?: TrackingEventRecord[]
  livestream?: LivestreamCoverage | null
  tasks?: CaseTaskSummary[] | CaseTaskRecord[]
  whatsappGroup: {
    status: string
    error: string | null
    participants: { name: string; phoneNumber: string; role: string; added: boolean; relationship: string | null }[]
  } | null
  resources?: CaseResources
}

export type FuneralCaseInput = {
  caseType: FuneralCaseRecord['caseType']
  reporterName: string
  contactPhone?: string
  deceasedName?: string
  dateOfDeath?: string
  serviceLocation?: string
  funeralAt?: string
  funeralLocation?: string
  policyNumber?: string
  requestedPlan?: string
  applicationChannel?: 'online' | 'at-fidelity'
  applicationLocation?: string
  requestedServices: string[]
  whatsappConsent: boolean
  documents?: { type: "BURIAL_ORDER" | "POLICE_CLEARANCE"; fileName: string; dataUrl?: string }[]
}

export type PolicyLookupRecord = {
  number: string
  holderName: string
  status: string
  planName: string
  coverAmount: number
  monthlyPremium: number
  startDate: string
  monthsPaid: number
  waitingPeriodMonths: number
  beneficiaries: { name: string; relationship: string; share?: number }[]
}

export type CaseStaff = { id: string; name: string; jobTitle?: string; phoneNumber: string | null }

export const getPolicyDetails = (policyNumber: string): Promise<PolicyLookupRecord | undefined> => {
  if (!env.useMock) {
    return get<PolicyLookupRecord>(`/me/policies/${encodeURIComponent(policyNumber.trim())}`)
  }
  const policy = findPolicyByNumber(policyNumber.trim())
  return Promise.resolve(policy ? {
    number: policy.number,
    holderName: policy.holderName,
    status: policy.status,
    planName: policy.planName,
    coverAmount: policy.coverAmount,
    monthlyPremium: policy.monthlyPremium,
    startDate: policy.startDate,
    monthsPaid: policy.monthsPaid,
    waitingPeriodMonths: policy.waitingPeriodMonths,
    beneficiaries: policy.beneficiaries.map(({ name, relationship, share }) => ({ name, relationship, share })),
  } : undefined)
}

export const getMyFuneralCases = () => env.useMock
  ? Promise.resolve([])
  : get<FuneralCaseRecord[]>('/me/funeral-cases')
export const getAdminFuneralCases = () => get<FuneralCaseRecord[]>('/admin/funeral-cases')
export const getCaseStaff = () => get<CaseStaff[]>('/admin/funeral-cases/staff')
export const getMyFuneralTasks = () => get<CaseTaskRecord[]>('/me/funeral-tasks')
export const submitFuneralCase = (input: FuneralCaseInput) => post<FuneralCaseRecord>('/me/funeral-cases', input)
export const assignFuneralCase = (caseId: string, staffUserId: string) =>
  post<FuneralCaseRecord>(`/admin/funeral-cases/${encodeURIComponent(caseId)}/assign`, { staffUserId })
export const retryCaseWhatsAppGroup = (caseId: string) =>
  post<{ status: string; error: string | null }>(`/admin/funeral-cases/${encodeURIComponent(caseId)}/whatsapp/retry`, {})
export const assignFuneralTask = (caseId: string, input: {
  assignedStaffUserId: string
  title: string
  description?: string
  priority: 'NORMAL' | 'HIGH' | 'URGENT'
  dueAt?: string
}) => post<{ task: CaseTaskRecord; notification: TaskNotification }>(
  `/admin/funeral-cases/${encodeURIComponent(caseId)}/tasks`,
  input,
)
export const updateMyFuneralTask = (taskId: string, input: {
  status: Exclude<CaseTaskStatus, 'ASSIGNED'>
  note?: string
}) => patch<{ task: CaseTaskRecord; notification: TaskNotification }>(
  `/me/funeral-tasks/${encodeURIComponent(taskId)}`,
  input,
)
export const inviteCaseRelative = (caseId: string, input: { name: string; relationship: string; phoneNumber: string; confirmsConsent: true }) =>
  post<{ status: string }>(`/me/funeral-cases/${encodeURIComponent(caseId)}/participants`, input)

export const requestLivestreamCoverage = (caseId: string) =>
  post<LivestreamCoverage>(`/me/funeral-cases/${encodeURIComponent(caseId)}/livestream`, { publicBroadcastConsent: true })

const staffLivestreamPath = (caseId: string) => `/admin/funeral-cases/${encodeURIComponent(caseId)}/livestream`
export const getCoordinatorLivestream = (caseId: string) => get<CoordinatorLivestream>(staffLivestreamPath(caseId))
export const prepareLivestreamFeed = (caseId: string) =>
  post<{ server: string; streamKey: string }>(`${staffLivestreamPath(caseId)}/prepare`, {}, { timeoutMs: 20_000 })
export const approveLivestream = (caseId: string) =>
  post<LivestreamCoverage>(`${staffLivestreamPath(caseId)}/approve`, { audioChecked: true, videoChecked: true }, { timeoutMs: 20_000 })
export const endLivestream = (caseId: string) => post<void>(`${staffLivestreamPath(caseId)}/end`, {}, { timeoutMs: 25_000 })

export const uploadCaseDocument = (
  caseId: string,
  doc: { type: 'BURIAL_ORDER' | 'POLICE_CLEARANCE'; fileName: string; dataUrl?: string },
) => post<CaseDocumentRecord>(`/me/funeral-cases/${encodeURIComponent(caseId)}/documents`, doc)
