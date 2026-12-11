import type { CaseDocument, OperationalForm } from './data'

export type OfficialFormType = Exclude<OperationalForm['type'], 'quotation'>
export type FormIntent = 'draft' | 'completed' | 'signed'

export type OfficialFormField = {
  name: string
  label: string
  type?: 'text' | 'date' | 'time' | 'number' | 'textarea' | 'select' | 'checkbox'
  required?: boolean
  fullWidth?: boolean
  options?: string[]
}

export type EquipmentRow = {
  id: string
  label: string
}

export type OfficialFormSection = {
  title: string
  fields?: OfficialFormField[]
  equipment?: EquipmentRow[]
  pageBreakBefore?: boolean
}

export type OfficialFormDefinition = {
  label: string
  title: string
  documentTypes: string[]
  sections: OfficialFormSection[]
  signatureFields: string[]
}

const yesNo = ['Yes', 'No']
const ratings = ['Excellent', 'Very good', 'Good', 'Fair', 'Poor']
const equipment: EquipmentRow[] = [
  { id: 'loweringMachine', label: 'Lowering machine' },
  { id: 'tent', label: 'Tent' },
  { id: 'chairs', label: 'Chairs' },
  { id: 'jack', label: 'Jack' },
  { id: 'wheelSpanner', label: 'Wheel spanner' },
  { id: 'spareWheel', label: 'Spare wheel' },
  { id: 'otherAccessories', label: 'Other accessories' },
]

const vehicleAndFeedbackSections: OfficialFormSection[] = [
  {
    title: 'Vehicle checklist — accessories taken and returned',
    equipment,
  },
  {
    title: 'Security office check and vehicle condition',
    fields: [
      { name: 'securityOfficerName', label: 'Security officer name' },
      { name: 'vehicleDateOut', label: 'Date checked out', type: 'date' },
      { name: 'vehicleChecklistReturnDate', label: 'Return date', type: 'date' },
      { name: 'securityOfficerSignatureName', label: 'Security officer signature — printed name' },
      { name: 'undertakerAcknowledged', label: 'Undertaker confirms vehicle and accessories were checked', type: 'select', options: yesNo },
      { name: 'undertakerAcknowledgementName', label: 'Undertaker acknowledgement — printed name' },
      { name: 'faultyOrLostEquipment', label: 'Faulty or lost equipment report', type: 'textarea', fullWidth: true },
      { name: 'vehiclePerformanceComment', label: 'Comment on vehicle performance', type: 'textarea', fullWidth: true },
    ],
  },
  {
    title: 'Client feedback',
    fields: [
      { name: 'timeKeeping', label: 'Time keeping', type: 'select', options: ratings },
      { name: 'dressing', label: 'Dressing', type: 'select', options: ratings },
      { name: 'serviceDelivery', label: 'Service delivery', type: 'select', options: ratings },
      { name: 'attitudeOfConsultant', label: 'Attitude of consultant', type: 'select', options: ratings },
      { name: 'attitudeOfDriver', label: 'Attitude of driver', type: 'select', options: ratings },
      { name: 'clientFeedbackComment', label: 'Client comment', type: 'textarea', fullWidth: true },
      { name: 'clientFeedbackChecklistReturned', label: 'Client feedback checklist returned', type: 'select', options: yesNo },
      { name: 'clientFeedbackName', label: 'Client name' },
      { name: 'clientFeedbackPhone', label: 'Phone number', type: 'text' },
      { name: 'clientFeedbackSignatureName', label: 'Client signature — printed name' },
      { name: 'clientFeedbackSignatureDate', label: 'Client signature date', type: 'date' },
    ],
  },
]

export const OFFICIAL_FORM_DEFINITIONS: Record<OfficialFormType, OfficialFormDefinition> = {
  'death-claim': {
    label: 'Death claim form',
    title: 'Death Claim Form — Group Scheme / Individual Policy',
    documentTypes: ['Death claim form'],
    signatureFields: ['claimantSignatureName', 'claimantSignatureDate'],
    sections: [
      {
        title: 'Branch and policy details',
        fields: [
          { name: 'branch', label: 'Branch', required: true },
          { name: 'policyType', label: 'Policy type', type: 'select', options: ['Group scheme', 'Individual policy'], required: true },
          { name: 'groupSchemeName', label: 'Name of group scheme' },
          { name: 'policyNumber', label: 'Policy number', required: true },
        ],
      },
      {
        title: 'A. Deceased particulars',
        fields: [
          { name: 'deceasedName', label: 'Full name', required: true },
          { name: 'dateOfBirth', label: 'Date of birth', type: 'date' },
          { name: 'identityNumber', label: 'National ID / birth certificate number' },
          { name: 'dateOfDeath', label: 'Date of death', type: 'date', required: true },
          { name: 'causeOfDeath', label: 'Cause of death', type: 'textarea', required: true, fullWidth: true },
          { name: 'accidentInquestDetails', label: 'If accident: inquest / police report details', type: 'textarea', fullWidth: true },
          { name: 'attendingDoctorNamesAddresses', label: 'Names and addresses of doctors who treated the deceased', type: 'textarea', fullWidth: true },
          { name: 'hospitalsClinics', label: 'Hospitals / clinics / dispensaries where treated', type: 'textarea', fullWidth: true },
          { name: 'illnessDuration', label: 'Duration of illness (dates or period)', type: 'textarea', fullWidth: true },
          { name: 'previousIllnessPeriods', label: 'Earlier periods of illness prior to joining the policy', type: 'textarea', fullWidth: true },
        ],
      },
      {
        title: 'B. Claimant details',
        fields: [
          { name: 'claimantName', label: 'Claimant full name', required: true },
          { name: 'claimantIdentityNumber', label: 'Claimant ID card number' },
          { name: 'claimantAddress', label: 'Claimant address', type: 'textarea', fullWidth: true },
          { name: 'claimantRelationshipToDeceased', label: 'Relationship to deceased', required: true },
          { name: 'claimantRelationshipToPolicyholder', label: 'Relationship to policyholder', required: true },
        ],
      },
      {
        title: 'C. Supporting documents supplied',
        fields: [
          { name: 'idOrBirthCertificateSupplied', label: 'Identification document / birth certificate', type: 'checkbox' },
          { name: 'bd11FormSupplied', label: 'BD11 form', type: 'checkbox' },
          { name: 'deathCertificateSupplied', label: 'Death certificate (if deceased has been buried)', type: 'checkbox' },
          { name: 'policeReportOrInquestSupplied', label: 'Police report / inquest', type: 'checkbox' },
          { name: 'claimantDeclarationAccepted', label: 'Claimant declaration signed', type: 'checkbox' },
          { name: 'claimantSignatureName', label: 'Claimant signature — printed name' },
          { name: 'claimantSignatureDate', label: 'Claimant signature date', type: 'date' },
        ],
      },
      {
        title: 'D. Fidelity administration — official use only',
        fields: [
          { name: 'memberNumber', label: 'Member number' },
          { name: 'deceasedRelationshipToPolicyholder', label: 'Deceased relationship to policyholder' },
          { name: 'lastPremiumPaymentDate', label: 'Date of payment of last premium', type: 'date' },
          { name: 'burialLocationType', label: 'Burial location', type: 'select', options: ['Local', 'National'] },
          { name: 'placeOfBurial', label: 'Place of burial' },
          { name: 'dateOfBurial', label: 'Date of burial', type: 'date' },
          { name: 'policyJoinDate', label: 'Date of joining policy', type: 'date' },
          { name: 'maximumDistance', label: 'Maximum distance' },
          { name: 'claimDecision', label: 'Claim decision', type: 'select', options: ['Pending review', 'Honoured', 'Rejected'] },
          { name: 'claimDecisionReason', label: 'Reason for rejection / decision notes', type: 'textarea', fullWidth: true },
        ],
      },
    ],
  },
  'body-removal': {
    label: 'Body removal form',
    title: 'Initial Service Removal Form — Particulars of Deceased',
    documentTypes: ['Body removal form'],
    signatureFields: ['nextOfKinSignatureName', 'nextOfKinSignatureDate'],
    sections: [
      {
        title: 'Deceased particulars',
        fields: [
          { name: 'deceasedName', label: 'First names and surname', required: true },
          { name: 'sex', label: 'Sex', type: 'select', options: ['Female', 'Male', 'Other / not recorded'] },
          { name: 'identityNumber', label: 'ID number' },
          { name: 'age', label: 'Age', type: 'number' },
          { name: 'placeOfDeath', label: 'Place of death', required: true },
          { name: 'hospitalBookNumber', label: 'Hospital B.O. / reference number' },
          { name: 'dateOfDeath', label: 'Date of death', type: 'date', required: true },
          { name: 'timeOfDeath', label: 'Time of death', type: 'time' },
          { name: 'collectionDate', label: 'Date collected', type: 'date' },
          { name: 'collectionTime', label: 'Time collected', type: 'time' },
          { name: 'mortuaryNumber', label: 'Mortuary number' },
          { name: 'receivingMortuary', label: 'Receiving mortuary' },
          { name: 'bodyTagNumber', label: 'Body tag number' },
        ],
      },
      {
        title: 'Next of kin / person requesting removal',
        fields: [
          { name: 'nextOfKinName', label: 'Name of next of kin', required: true },
          { name: 'nextOfKinRelationship', label: 'Relationship to deceased', required: true },
          { name: 'nextOfKinPhone', label: 'Contact phone number', required: true },
          { name: 'nextOfKinAddress', label: 'Physical address', type: 'textarea', fullWidth: true },
        ],
      },
      {
        title: 'Burial, cremation and personal effects',
        fields: [
          { name: 'disposition', label: 'Burial / cremation', type: 'select', options: ['Burial', 'Cremation', 'To be confirmed'] },
          { name: 'causeOfDeath', label: 'Cause of death', type: 'textarea', fullWidth: true },
          { name: 'clothingAndJewellery', label: 'Clothing items / jewellery accompanying the deceased', type: 'textarea', fullWidth: true },
          { name: 'jewelleryDisposition', label: 'Jewellery instruction', type: 'select', options: ['Not applicable', 'Destroy', 'Leave on deceased', 'Hand to next of kin'] },
          { name: 'itemsHandedToNextOfKin', label: 'Items handed to next of kin', type: 'textarea', fullWidth: true },
          { name: 'removalRemarks', label: 'Remarks', type: 'textarea', fullWidth: true },
        ],
      },
      {
        title: 'Undertaker / family declaration and signatures',
        fields: [
          { name: 'undertakerName', label: 'Undertaker collecting the deceased', required: true },
          { name: 'removalTeam', label: 'Removal team / vehicle' },
          { name: 'chargesAcknowledged', label: 'Removal charges and applicable terms acknowledged', type: 'checkbox' },
          { name: 'nextOfKinSignatureName', label: 'Next of kin signature — printed name' },
          { name: 'nextOfKinSignatureDate', label: 'Next of kin signature date', type: 'date' },
          { name: 'undertakerSignatureName', label: 'Undertaker signature — printed name' },
          { name: 'undertakerSignatureDate', label: 'Undertaker signature date', type: 'date' },
        ],
      },
    ],
  },
  'body-identification': {
    label: 'Body identification and sign-off form',
    title: 'Body Identification and Sign-off Form',
    documentTypes: ['Body identification form', 'Sign-off form'],
    signatureFields: ['familySignatureName', 'familySignatureDate', 'fidelityRepresentativeSignatureName', 'fidelityRepresentativeSignatureDate'],
    sections: [
      {
        title: 'Deceased details',
        fields: [
          { name: 'deceasedName', label: 'Name', required: true },
          { name: 'idBurialOrderNumber', label: 'ID / burial order number' },
          { name: 'dateOfDeath', label: 'Date of death', type: 'date', required: true },
          { name: 'mortuaryNumber', label: 'Mortuary number' },
        ],
      },
      {
        title: 'Body identification and preparation',
        fields: [
          { name: 'identifiedByName', label: 'Person identifying the body', required: true },
          { name: 'bodyIdentityConfirmed', label: 'Body identity confirmed', type: 'select', options: yesNo, required: true },
          { name: 'identityDescription', label: 'Identification confirmation / description', type: 'textarea', fullWidth: true },
          { name: 'bodyCondition', label: 'Condition of the body', type: 'textarea', fullWidth: true },
          { name: 'bodyWashed', label: 'Washed', type: 'select', options: yesNo },
          { name: 'bodyEmbalmed', label: 'Embalmed', type: 'select', options: yesNo },
        ],
      },
      {
        title: 'Family receipt and sign-off',
        fields: [
          { name: 'receivedBodyAcknowledged', label: 'I confirm I have received / identified the deceased and the body was handled with dignity and respect', type: 'checkbox' },
          { name: 'familyRepresentativeName', label: 'Family representative name', required: true },
          { name: 'familyRepresentativeRelationship', label: 'Relationship to deceased' },
          { name: 'familyRepresentativePhone', label: 'Contact number' },
          { name: 'familySignatureName', label: 'Family signature — printed name' },
          { name: 'familySignatureDate', label: 'Family signature date', type: 'date' },
        ],
      },
      {
        title: 'Fidelity Funeral Services representative',
        fields: [
          { name: 'fidelityRepresentativeName', label: 'Representative name' },
          { name: 'fidelityRepresentativeSignatureName', label: 'Representative signature — printed name' },
          { name: 'fidelityRepresentativeSignatureDate', label: 'Representative signature date', type: 'date' },
        ],
      },
    ],
  },
  'sign-off': {
    label: 'Mortuary / items sign-off form',
    title: 'Mortuary, Clothing and Items Handover Sign-off',
    documentTypes: ['Sign-off form'],
    signatureFields: ['recipientSignatureName', 'recipientSignatureDate', 'fidelityRepresentativeSignatureName', 'fidelityRepresentativeSignatureDate'],
    sections: [
      {
        title: 'Handover details',
        fields: [
          { name: 'deceasedName', label: 'Deceased name', required: true },
          { name: 'caseReference', label: 'Case / burial order number' },
          { name: 'mortuaryNumber', label: 'Mortuary number / body tag' },
          { name: 'handoverPurpose', label: 'Handover purpose', type: 'select', options: ['Clothing / personal effects', 'Body release from mortuary', 'Chapel handover', 'Other'] },
          { name: 'handoverDate', label: 'Handover date', type: 'date', required: true },
          { name: 'handoverTime', label: 'Handover time', type: 'time' },
          { name: 'itemsReleased', label: 'Items / clothing / documents released', type: 'textarea', fullWidth: true },
          { name: 'finalRemarks', label: 'Final remarks / discrepancies', type: 'textarea', fullWidth: true },
        ],
      },
      {
        title: 'Recipient and Fidelity confirmation',
        fields: [
          { name: 'releasedToName', label: 'Released to — full name', required: true },
          { name: 'releasedToRelationship', label: 'Relationship to deceased' },
          { name: 'releasedToIdentityNumber', label: 'ID number' },
          { name: 'releasedToContact', label: 'Contact number' },
          { name: 'recipientAcknowledged', label: 'Recipient confirms the listed items / body were received', type: 'checkbox' },
          { name: 'recipientSignatureName', label: 'Recipient signature — printed name' },
          { name: 'recipientSignatureDate', label: 'Recipient signature date', type: 'date' },
          { name: 'fidelityRepresentativeName', label: 'Fidelity representative name' },
          { name: 'fidelityRepresentativeSignatureName', label: 'Fidelity representative signature — printed name' },
          { name: 'fidelityRepresentativeSignatureDate', label: 'Fidelity representative signature date', type: 'date' },
        ],
      },
    ],
  },
  service: {
    label: 'Service form and vehicle checklist (front and back)',
    title: 'Service Form and Vehicle Checklist',
    documentTypes: ['Service form', 'Vehicle checklist', 'Client feedback / checklist'],
    signatureFields: ['undertakerSignatureName', 'consultantSignatureName', 'supervisorSignatureName', 'securityOfficerSignatureName', 'undertakerAcknowledgementName'],
    sections: [
      {
        title: 'Front — client details',
        fields: [
          { name: 'deceasedName', label: 'Name of deceased', required: true },
          { name: 'clientAddress', label: 'Client address', type: 'textarea', fullWidth: true },
          { name: 'serviceFormDate', label: 'Date', type: 'date', required: true },
        ],
      },
      {
        title: 'Front — undertakers and funeral details',
        fields: [
          { name: 'removalUndertaker', label: 'Removal undertaker' },
          { name: 'buryingUndertaker', label: 'Burying undertaker' },
          { name: 'removalDate', label: 'Removal date', type: 'date' },
          { name: 'burialDate', label: 'Date of burial', type: 'date', required: true },
          { name: 'placeOfBurial', label: 'Place of burial', required: true },
          { name: 'burialDistance', label: 'Burial distance' },
          { name: 'estimatedBurialTime', label: 'Estimated burial time', type: 'time' },
          { name: 'allocatedVehicle', label: 'Allocated vehicle' },
          { name: 'vehicleReturnDate', label: 'Vehicle return date', type: 'date' },
        ],
      },
      {
        title: 'Front — sign-off',
        fields: [
          { name: 'undertakerSignatureName', label: 'Signed — undertaker' },
          { name: 'consultantSignatureName', label: 'Signed — consultant' },
          { name: 'supervisorSignatureName', label: 'Signed — supervisor' },
        ],
      },
      ...vehicleAndFeedbackSections.map((section) => ({ ...section, pageBreakBefore: section.title.startsWith('Vehicle checklist') })),
    ],
  },
  'vehicle-checklist': {
    label: 'Vehicle checklist and client feedback (back)',
    title: 'Vehicle Checklist and Client Feedback',
    documentTypes: ['Vehicle checklist', 'Client feedback / checklist'],
    signatureFields: ['securityOfficerSignatureName', 'undertakerAcknowledgementName', 'clientFeedbackSignatureName', 'clientFeedbackSignatureDate'],
    sections: vehicleAndFeedbackSections,
  },
  'client-feedback': {
    label: 'Client feedback / post-funeral checklist',
    title: 'Client Feedback and Post-funeral Checklist',
    documentTypes: ['Client feedback / checklist'],
    signatureFields: ['clientFeedbackSignatureName', 'clientFeedbackSignatureDate'],
    sections: [
      {
        title: 'Client and service feedback',
        fields: [
          { name: 'clientFeedbackName', label: 'Client name', required: true },
          { name: 'clientFeedbackPhone', label: 'Phone number' },
          { name: 'clientFeedbackDate', label: 'Date', type: 'date', required: true },
          { name: 'timeKeeping', label: 'Time keeping', type: 'select', options: ratings },
          { name: 'dressing', label: 'Dressing', type: 'select', options: ratings },
          { name: 'serviceDelivery', label: 'Service delivery', type: 'select', options: ratings },
          { name: 'attitudeOfConsultant', label: 'Attitude of consultant', type: 'select', options: ratings },
          { name: 'attitudeOfDriver', label: 'Attitude of driver', type: 'select', options: ratings },
          { name: 'clientFeedbackChecklistReturned', label: 'Checklist returned', type: 'select', options: yesNo },
          { name: 'clientFeedbackComment', label: 'Comment', type: 'textarea', fullWidth: true },
          { name: 'clientFeedbackSignatureName', label: 'Client signature — printed name' },
          { name: 'clientFeedbackSignatureDate', label: 'Signature date', type: 'date' },
        ],
      },
    ],
  },
}

export function getOfficialFormType(type: OperationalForm['type']): OfficialFormType | undefined {
  return type === 'quotation' ? undefined : type
}

export function getFormFieldNames(type: OfficialFormType): string[] {
  return OFFICIAL_FORM_DEFINITIONS[type].sections.flatMap((section) => [
    ...(section.fields ?? []).map((field) => field.name),
    ...(section.equipment ?? []).flatMap((row) => [`${row.id}Taken`, `${row.id}Returned`]),
  ])
}

export function getOfficialFormDocumentTypes(type: OfficialFormType): string[] {
  return OFFICIAL_FORM_DEFINITIONS[type].documentTypes
}

export function receiveOfficialFormDocuments(
  documents: CaseDocument[],
  type: OfficialFormType,
  receivedAt: string,
  receivedBy: string,
): CaseDocument[] {
  const documentTypes = getOfficialFormDocumentTypes(type)
  return documents.map((document) =>
    documentTypes.includes(document.type) && document.status === 'missing'
      ? { ...document, status: 'received', receivedAt, receivedBy }
      : document,
  )
}

export function validateOfficialFormSubmission(
  type: OfficialFormType,
  data: Record<string, string | boolean>,
  intent: FormIntent,
  recordedBy: string,
): string[] {
  if (intent === 'draft') return []

  const definition = OFFICIAL_FORM_DEFINITIONS[type]
  const missing = definition.sections
    .flatMap((section) => section.fields ?? [])
    .filter((field) => field.required && !String(data[field.name] ?? '').trim())
    .map((field) => field.label)

  if (!recordedBy.trim()) missing.push('Staff member recording this form')
  if (intent === 'signed') {
    definition.signatureFields
      .filter((field) => !String(data[field] ?? '').trim())
      .forEach((field) => {
        const label = definition.sections.flatMap((section) => section.fields ?? []).find((entry) => entry.name === field)?.label ?? field
        missing.push(label)
      })
  }
  return [...new Set(missing)]
}

export function buildOfficialFormRecord(
  type: OfficialFormType,
  data: Record<string, string | boolean>,
  existing: OperationalForm | undefined,
  intent: FormIntent,
  recordedBy: string,
  now: string,
): OperationalForm {
  return {
    id: existing?.id ?? `form-${type}-${globalThis.crypto?.randomUUID?.() ?? now}`,
    type,
    status: intent,
    data,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    signedBy: intent === 'signed' ? recordedBy.trim() : undefined,
    signedAt: intent === 'signed' ? now : undefined,
  }
}
