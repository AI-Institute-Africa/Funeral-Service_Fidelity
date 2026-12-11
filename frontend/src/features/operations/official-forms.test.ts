import { describe, expect, it } from 'vitest'
import type { CaseDocument, OperationalForm } from './data'
import {
  buildOfficialFormRecord,
  getOfficialFormDocumentTypes,
  getFormFieldNames,
  OFFICIAL_FORM_DEFINITIONS,
  receiveOfficialFormDocuments,
  validateOfficialFormSubmission,
} from './official-forms'

describe('official funeral form definitions', () => {
  it('captures the scanned death claim particulars, claimant, documents and administration fields', () => {
    const fields = getFormFieldNames('death-claim')

    expect(fields).toEqual(expect.arrayContaining([
      'branch',
      'policyType',
      'dateOfBirth',
      'identityNumber',
      'attendingDoctorNamesAddresses',
      'claimantRelationshipToPolicyholder',
      'bd11FormSupplied',
      'policeReportOrInquestSupplied',
      'lastPremiumPaymentDate',
      'claimDecision',
    ]))
  })

  it('tracks removal particulars and taken/returned equipment on the service form reverse', () => {
    const removalFields = getFormFieldNames('body-removal')
    const serviceFields = getFormFieldNames('service')

    expect(removalFields).toEqual(expect.arrayContaining([
      'placeOfDeath',
      'hospitalBookNumber',
      'collectionTime',
      'nextOfKinAddress',
      'disposition',
      'jewelleryDisposition',
      'nextOfKinSignatureName',
    ]))
    expect(serviceFields).toEqual(expect.arrayContaining([
      'burialDistance',
      'estimatedBurialTime',
      'allocatedVehicle',
      'loweringMachineTaken',
      'loweringMachineReturned',
      'securityOfficerSignatureName',
      'clientFeedbackSignatureDate',
    ]))
  })

  it('links completed official forms to the matching case document records', () => {
    expect(getOfficialFormDocumentTypes('body-identification')).toEqual([
      'Body identification form',
      'Sign-off form',
    ])
    expect(getOfficialFormDocumentTypes('service')).toEqual([
      'Service form',
      'Vehicle checklist',
      'Client feedback / checklist',
    ])

    const documents: CaseDocument[] = [
      { id: 'service', type: 'Service form', status: 'missing', receivedBy: '', verifiedBy: '', notes: '' },
      { id: 'vehicle', type: 'Vehicle checklist', status: 'verified', receivedBy: 'Staff', verifiedBy: 'Reviewer', notes: '' },
      { id: 'feedback', type: 'Client feedback / checklist', status: 'missing', receivedBy: '', verifiedBy: '', notes: '' },
    ]
    const received = receiveOfficialFormDocuments(documents, 'service', '2026-12-11T08:00:00.000Z', 'Staff')

    expect(received[0]).toMatchObject({ status: 'received', receivedBy: 'Staff' })
    expect(received[1]).toMatchObject({ status: 'verified', verifiedBy: 'Reviewer' })
    expect(received[2]).toMatchObject({ status: 'received', receivedBy: 'Staff' })
  })

  it('requires form particulars for completion and signatory details for a signed record', () => {
    const validClaim = {
      branch: 'Harare',
      policyType: 'Group scheme',
      policyNumber: 'POL-123',
      deceasedName: 'Sample Person',
      dateOfDeath: '2026-12-10',
      causeOfDeath: 'Natural causes',
      claimantName: 'Sample Claimant',
      claimantRelationshipToDeceased: 'Child',
      claimantRelationshipToPolicyholder: 'Child',
    }

    expect(validateOfficialFormSubmission('death-claim', {}, 'draft', '')).toEqual([])
    expect(validateOfficialFormSubmission('death-claim', validClaim, 'completed', 'Staff')).toEqual([])
    expect(validateOfficialFormSubmission('death-claim', {}, 'completed', 'Staff')).toContain('Policy number')
    expect(validateOfficialFormSubmission('death-claim', validClaim, 'signed', 'Staff')).toEqual(expect.arrayContaining([
      'Claimant signature — printed name',
      'Claimant signature date',
    ]))
  })

  it('preserves form identity and original creation time while recording a signed update', () => {
    const existing: OperationalForm = {
      id: 'form-existing',
      type: 'body-removal',
      status: 'draft',
      data: {},
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
    }
    const updated = buildOfficialFormRecord(
      'body-removal',
      { deceasedName: 'Sample Person' },
      existing,
      'signed',
      'Staff Member',
      '2026-12-11T08:00:00.000Z',
    )

    expect(updated).toMatchObject({
      id: existing.id,
      createdAt: existing.createdAt,
      updatedAt: '2026-12-11T08:00:00.000Z',
      status: 'signed',
      signedBy: 'Staff Member',
      signedAt: '2026-12-11T08:00:00.000Z',
    })
  })
})

it('keeps the scanned client feedback rating scale', () => {
  const labels = OFFICIAL_FORM_DEFINITIONS['client-feedback'].sections
    .flatMap((section) => section.fields ?? [])
    .filter((field) => field.type === 'select')

  expect(labels.find((field) => field.name === 'timeKeeping')?.options).toEqual([
    'Excellent',
    'Very good',
    'Good',
    'Fair',
    'Poor',
  ])
})
