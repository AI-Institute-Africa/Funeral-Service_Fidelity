import { useEffect, useState, type FormEvent } from 'react'
import { StatusChip } from '@/components/ui/StatusChip'
import type { FuneralCase, OperationalForm } from './data'
import {
  buildOfficialFormRecord,
  getOfficialFormType,
  OFFICIAL_FORM_DEFINITIONS,
  receiveOfficialFormDocuments,
  validateOfficialFormSubmission,
  type FormIntent,
  type OfficialFormField,
  type OfficialFormSection,
  type OfficialFormType,
} from './official-forms'

type ChangeCase = (
  id: string,
  action: string,
  summary: string,
  update: (item: FuneralCase) => FuneralCase,
) => void

type OfficialFormsWorkspaceProps = {
  item: FuneralCase
  actor: string
  changeCase: ChangeCase
  onOpenFinance: () => void
}

const formTypes = Object.keys(OFFICIAL_FORM_DEFINITIONS) as OfficialFormType[]
const nowIso = () => new Date().toISOString()

function caseDefaults(item: FuneralCase): Record<string, string> {
  return {
    branch: item.branch,
    policyNumber: item.policyReference ?? '',
    deceasedName: item.deceasedName,
    dateOfDeath: item.dateOfDeath,
    claimantName: item.customerName,
    nextOfKinName: item.customerName,
    nextOfKinPhone: item.phone,
    nextOfKinAddress: item.serviceLocation,
    clientName: item.customerName,
    clientAddress: item.serviceLocation,
    clientPhone: item.phone,
    clientFeedbackName: item.customerName,
    clientFeedbackPhone: item.phone,
    caseReference: item.reference,
    placeOfBurial: item.funeralLocation,
    burialDate: item.funeralAt?.slice(0, 10) ?? '',
  }
}

function formatValue(value: string | boolean | undefined): string {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  return value?.trim() || '—'
}

function labelForName(name: string): string {
  return name
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (letter) => letter.toUpperCase())
}

function defaultForField(field: OfficialFormField, item: FuneralCase, saved?: OperationalForm): string | boolean {
  const savedValue = saved?.data[field.name]
  if (savedValue !== undefined) return savedValue
  return caseDefaults(item)[field.name] ?? ''
}

function renderField(field: OfficialFormField, item: FuneralCase, saved?: OperationalForm) {
  const value = defaultForField(field, item, saved)
  const type = field.type ?? 'text'

  if (type === 'checkbox') {
    return (
      <label className="field operations__check official-form__check" key={field.name}>
        <input type="checkbox" name={field.name} defaultChecked={value === true} />
        <span>{field.label}</span>
      </label>
    )
  }

  if (type === 'select') {
    return (
      <label className={`field${field.fullWidth ? ' operations__form-wide' : ''}`} key={field.name}>
        <span className="field__label">{field.label}</span>
        <select className="select" name={field.name} defaultValue={String(value)} required={field.required}>
          <option value="">Select</option>
          {(field.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      </label>
    )
  }

  if (type === 'textarea') {
    return (
      <label className={`field operations__form-wide${field.fullWidth ? ' operations__form-wide' : ''}`} key={field.name}>
        <span className="field__label">{field.label}</span>
        <textarea className="input" name={field.name} rows={3} defaultValue={String(value)} required={field.required} />
      </label>
    )
  }

  return (
    <label className={`field${field.fullWidth ? ' operations__form-wide' : ''}`} key={field.name}>
      <span className="field__label">{field.label}</span>
      <input
        className="input"
        name={field.name}
        type={type}
        min={type === 'number' ? '0' : undefined}
        step={type === 'number' ? '1' : undefined}
        defaultValue={String(value)}
        required={field.required}
      />
    </label>
  )
}

function renderEquipment(section: OfficialFormSection, saved?: OperationalForm) {
  if (!section.equipment?.length) return null
  return (
    <div className="table-wrap official-form__equipment-wrap">
      <table className="data-table official-form__equipment">
        <thead><tr><th>Accessory</th><th>Taken out</th><th>Returned</th></tr></thead>
        <tbody>{section.equipment.map((entry) => (
          <tr key={entry.id}>
            <th scope="row">{entry.label}</th>
            {(['Taken', 'Returned'] as const).map((direction) => {
              const name = `${entry.id}${direction}`
              return (
                <td key={name}>
                  <label className="official-form__equipment-check">
                    <span className="visually-hidden">{entry.label} {direction.toLowerCase()}</span>
                    <input type="checkbox" name={name} defaultChecked={saved?.data[name] === true} />
                  </label>
                </td>
              )
            })}
          </tr>
        ))}</tbody>
      </table>
    </div>
  )
}

function storedSection(section: OfficialFormSection, data: Record<string, string | boolean>) {
  return (
    <section className={`official-form-sheet__section${section.pageBreakBefore ? ' official-form-sheet__section--new-page' : ''}`} key={section.title}>
      <h4>{section.title}</h4>
      {section.fields?.length ? (
        <dl className="official-form-sheet__details">
          {section.fields.map((field) => (
            <div key={field.name}>
              <dt>{field.label}</dt>
              <dd>{formatValue(data[field.name])}</dd>
              {field.label.toLowerCase().includes('signature') && !field.label.toLowerCase().includes('date') && <dd className="official-form-sheet__signature-line">Signature: ______________________________</dd>}
            </div>
          ))}
        </dl>
      ) : null}
      {section.equipment?.length ? (
        <table className="official-form-sheet__table">
          <thead><tr><th>Accessory</th><th>Taken out</th><th>Returned</th></tr></thead>
          <tbody>{section.equipment.map((entry) => (
            <tr key={entry.id}>
              <th>{entry.label}</th>
              <td>{formatValue(data[`${entry.id}Taken`])}</td>
              <td>{formatValue(data[`${entry.id}Returned`])}</td>
            </tr>
          ))}</tbody>
        </table>
      ) : null}
    </section>
  )
}

function OfficialFormSheet({ item, form }: { item: FuneralCase; form: OperationalForm }) {
  const type = getOfficialFormType(form.type)
  const definition = type ? OFFICIAL_FORM_DEFINITIONS[type] : undefined
  return (
    <div className="official-form-sheet">
      <header className="official-form-sheet__header">
        <p className="eyebrow">Fidelity Life Assurance · Funeral Services</p>
        <h3>{definition?.title ?? 'Quotation form record'}</h3>
        <p>Case {item.reference} · Branch {item.branch} · {item.type === 'policy-covered' ? 'Policy-covered' : 'Cash client'}</p>
        <p>Deceased: {item.deceasedName} · Client / next of kin: {item.customerName} · Contact: {item.phone || '—'}</p>
      </header>
      {definition
        ? definition.sections.map((section) => storedSection(section, form.data))
        : <dl className="official-form-sheet__details">{Object.entries(form.data).map(([key, value]) => <div key={key}><dt>{labelForName(key)}</dt><dd>{formatValue(value)}</dd></div>)}</dl>}
      <footer className="official-form-sheet__footer">
        <span>Status: {form.status}</span>
        {form.signedBy && <span>Recorded by: {form.signedBy}{form.signedAt ? ` · ${new Date(form.signedAt).toLocaleString()}` : ''}</span>}
      </footer>
    </div>
  )
}

export function OfficialFormsWorkspace({ item, actor, changeCase, onOpenFinance }: OfficialFormsWorkspaceProps) {
  const initialType: OfficialFormType = item.type === 'policy-covered' ? 'death-claim' : 'body-removal'
  const [selectedType, setSelectedType] = useState<OfficialFormType>(initialType)
  const [printingId, setPrintingId] = useState('')
  const [error, setError] = useState('')
  const forms = item.operationalForms ?? []
  const selected = forms.find((entry) => entry.type === selectedType)
  const definition = OFFICIAL_FORM_DEFINITIONS[selectedType]
  const availableFormTypes = item.type === 'policy-covered' ? formTypes : formTypes.filter((type) => type !== 'death-claim')
  const booleanNames = definition.sections.flatMap((section) => [
    ...(section.fields ?? []).filter((field) => field.type === 'checkbox').map((field) => field.name),
    ...(section.equipment ?? []).flatMap((entry) => [`${entry.id}Taken`, `${entry.id}Returned`]),
  ])

  useEffect(() => {
    if (!printingId) return
    const timer = window.setTimeout(() => {
      window.print()
      setPrintingId('')
    }, 100)
    return () => window.clearTimeout(timer)
  }, [printingId])

  const saveForm = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const formElement = event.currentTarget
    const formData = new FormData(formElement)
    const submitter = (event.nativeEvent as SubmitEvent).submitter
    const intent = submitter instanceof HTMLButtonElement ? submitter.value as FormIntent : 'completed'
    const recordedBy = String(formData.get('recordedBy') ?? '').trim()
    const data: Record<string, string | boolean> = {}
    formData.forEach((value, key) => {
      if (key !== 'recordedBy' && typeof value === 'string') data[key] = value
    })
    booleanNames.forEach((name) => {
      const input = formElement.elements.namedItem(name)
      data[name] = input instanceof HTMLInputElement && input.checked
    })

    const missing = validateOfficialFormSubmission(selectedType, data, intent, recordedBy)
    if (missing.length) {
      setError(`Complete these fields before saving as ${intent}: ${missing.join(', ')}.`)
      const firstMissing = missing[0]
      const missingField = definition.sections.flatMap((section) => section.fields ?? []).find((field) => field.label === firstMissing)
      const missingControl = missingField
        ? formElement.elements.namedItem(missingField.name)
        : formElement.elements.namedItem('recordedBy')
      if (missingControl instanceof HTMLElement) missingControl.focus()
      return
    }

    const saved = buildOfficialFormRecord(selectedType, data, selected, intent, recordedBy, nowIso())
    const receivedDocuments = intent === 'draft' ? [] : OFFICIAL_FORM_DEFINITIONS[selectedType].documentTypes
    changeCase(
      item.id,
      selected ? 'Updated official form' : 'Saved official form',
      `${definition.label} recorded as ${intent} for ${item.reference}.${receivedDocuments.length ? ` ${receivedDocuments.join(', ')} marked received.` : ''}`,
      (current) => ({
        ...current,
        operationalForms: selected
          ? (current.operationalForms ?? []).map((entry) => entry.id === selected.id ? saved : entry)
          : [...(current.operationalForms ?? []), saved],
        documents: intent === 'draft'
          ? current.documents
          : receiveOfficialFormDocuments(current.documents, selectedType, saved.updatedAt, actor),
      }),
    )
    setError('')
  }

  return (
    <div className="page-stack">
      <div className="operations__notice">
        <strong>Official funeral forms</strong>
        <span>Complete the scanned forms below. Use Save draft while information is being collected; completing or recording a signed form requires the listed details. Print a form for handwritten signatures where needed.</span>
      </div>

      {item.type === 'cash-walk-in' && (
        <section className="card operations__panel">
          <h3>Quotation / estimate form</h3>
          <p className="muted">The official quotation and invoice are generated from approved, priced showroom items so the totals and prices remain controlled.</p>
          <button className="btn btn--outline" type="button" onClick={onOpenFinance}>Open showroom quotation</button>
        </section>
      )}

      <section className="card operations__panel">
        <h3>Complete a Fidelity form</h3>
        <div className="operations__form-row">
          <label className="field">
            <span className="field__label">Form</span>
            <select className="select" value={selectedType} onChange={(event) => {
              setSelectedType(event.target.value as OfficialFormType)
              setError('')
            }}>
              {availableFormTypes.map((type) => <option key={type} value={type}>{OFFICIAL_FORM_DEFINITIONS[type].label}</option>)}
            </select>
          </label>
        </div>
        <p className="muted">Case {item.reference} · {item.deceasedName} · {item.customerName} · {item.phone || 'No contact number recorded'}</p>
        <form className="operations__form official-form__editor" onSubmit={saveForm}>
          {definition.sections.map((section) => (
            <fieldset className={`official-form__section${section.pageBreakBefore ? ' official-form__section--back' : ''}`} key={section.title}>
              <legend>{section.title}</legend>
              {section.fields?.length ? <div className="operations__form-grid">{section.fields.map((field) => renderField(field, item, selected))}</div> : null}
              {renderEquipment(section, selected)}
            </fieldset>
          ))}
          <label className="field official-form__recorder">
            <span className="field__label">Staff member recording / verifying this form</span>
            <input className="input" name="recordedBy" defaultValue={selected?.signedBy ?? actor} />
          </label>
          {error && <p className="operations__error" role="alert">{error}</p>}
          <div className="official-form__actions">
            <button className="btn btn--outline" type="submit" value="draft" formNoValidate>Save draft</button>
            <button className="btn btn--primary" type="submit" value="completed">Record completed form</button>
            <button className="btn btn--outline" type="submit" value="signed">Record signed form</button>
          </div>
        </form>
      </section>

      <section className="card operations__panel">
        <h3>Saved official form records</h3>
        {forms.length ? (
          <div className="operations__item-list">{forms.map((form) => {
            const type = getOfficialFormType(form.type)
            const label = type ? OFFICIAL_FORM_DEFINITIONS[type].label : 'Quotation form record'
            return (
              <article className={`operations__record operations__quote-print${printingId === form.id ? ' is-printing' : ''}`} key={form.id}>
                <div className="operations__record-heading">
                  <div>
                    <h4>{label}</h4>
                    <p className="muted">{form.status} · Updated {new Date(form.updatedAt).toLocaleString()}{form.signedBy ? ` · Recorded by ${form.signedBy}` : ''}</p>
                  </div>
                  <StatusChip tone={form.status === 'signed' ? 'success' : form.status === 'draft' ? 'warning' : 'info'}>{form.status}</StatusChip>
                </div>
                <OfficialFormSheet item={item} form={form} />
                <div className="operations__quote-actions">
                  <button className="btn btn--outline btn--sm" type="button" onClick={() => setPrintingId(form.id)}>Print form</button>
                </div>
              </article>
            )
          })}</div>
        ) : <p className="muted">No official form records saved yet.</p>}
      </section>
    </div>
  )
}
