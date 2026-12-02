import { get, post } from '@/lib/http'
import type { CaseStage } from './data'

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
  whatsappGroup: {
    status: string
    error: string | null
    participants: { name: string; phoneNumber: string; role: string; added: boolean; relationship: string | null }[]
  } | null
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

export type CaseStaff = { id: string; name: string; jobTitle?: string; phoneNumber: string | null }

export const getMyFuneralCases = () => get<FuneralCaseRecord[]>('/me/funeral-cases')
export const getAdminFuneralCases = () => get<FuneralCaseRecord[]>('/admin/funeral-cases')
export const getCaseStaff = () => get<CaseStaff[]>('/admin/funeral-cases/staff')
export const submitFuneralCase = (input: FuneralCaseInput) => post<FuneralCaseRecord>('/me/funeral-cases', input)
export const assignFuneralCase = (caseId: string, staffUserId: string) =>
  post<FuneralCaseRecord>(`/admin/funeral-cases/${encodeURIComponent(caseId)}/assign`, { staffUserId })
export const retryCaseWhatsAppGroup = (caseId: string) =>
  post<{ status: string; error: string | null }>(`/admin/funeral-cases/${encodeURIComponent(caseId)}/whatsapp/retry`, {})
export const inviteCaseRelative = (caseId: string, input: { name: string; relationship: string; phoneNumber: string; confirmsConsent: true }) =>
  post<{ status: string }>(`/me/funeral-cases/${encodeURIComponent(caseId)}/participants`, input)

export const uploadCaseDocument = (
  caseId: string,
  doc: { type: 'BURIAL_ORDER' | 'POLICE_CLEARANCE'; fileName: string; dataUrl?: string },
) => post<CaseDocumentRecord>(`/me/funeral-cases/${encodeURIComponent(caseId)}/documents`, doc)
