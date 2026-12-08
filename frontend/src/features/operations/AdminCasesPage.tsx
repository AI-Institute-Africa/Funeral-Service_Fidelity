import { RevealPhone } from '@/features/admin/RevealPhone'
import { useEffect, useState, type FormEvent } from 'react'
import { Section } from '@/components/ui/Section'
import { useAccess, useAuth } from '@/features/auth'
import { can } from '@/features/auth/access'
import { FuneralFeedbackResults } from '@/features/funeral-feedback/FuneralFeedbackResults'
import { CoordinatorLivestreamPanel } from './CoordinatorLivestreamPanel'
import {
  assignFuneralCase,
  assignFuneralTask,
  getAdminFuneralCases,
  getCaseStaff,
  retryCaseWhatsAppGroup,
  type CaseStaff,
  type FuneralCaseRecord,
} from './cases-api'
import './cases.css'
import {
  getAdminResourceCatalog,
  updateCaseResources,
  type ResourceCatalog,
} from './resource-api'

function AdminCasesPage() {
  const { user } = useAuth()
  const { access } = useAccess()
  const canViewStream = can(access, 'stream', 'view')
  const canEditStream = can(access, 'stream', 'edit')
  const [cases, setCases] = useState<FuneralCaseRecord[]>([])
  const [staff, setStaff] = useState<CaseStaff[]>([])
  const [resources, setResources] = useState<ResourceCatalog>({ assets: [], inventory: [], goodsReceived: [], movements: [], issues: [] })
  const [busyId, setBusyId] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [feedbackCase, setFeedbackCase] = useState('')
  const [coverageCase, setCoverageCase] = useState('')

  const refresh = async () => {
    const [caseRows, staffRows, resourceCatalog] = await Promise.all([getAdminFuneralCases(), getCaseStaff(), getAdminResourceCatalog()])
    setCases(caseRows)
    setStaff(staffRows)
    setResources(resourceCatalog)
  }

  useEffect(() => {
    void Promise.resolve().then(refresh).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Funeral cases could not be loaded.'))
    const timer = window.setInterval(() => {
      void getAdminFuneralCases().then(setCases).catch((caught: unknown) => {
        setError(caught instanceof Error ? caught.message : 'Funeral case updates could not be loaded.')
      })
    }, 15_000)
    return () => window.clearInterval(timer)
  }, [])

  const assign = async (caseId: string, staffUserId: string) => {
    if (!staffUserId) return
    setBusyId(caseId)
    setError('')
    setNotice('')
    try {
      await assignFuneralCase(caseId, staffUserId)
      setNotice('✅ Case assigned! The coordinator and family have been automatically notified via WhatsApp, SMS, and Email.')
      await refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The case could not be assigned.')
    } finally {
      setBusyId('')
    }
  }

  const retryGroup = async (caseId: string) => {
    setBusyId(caseId)
    setError('')
    setNotice('')
    try {
      const result = await retryCaseWhatsAppGroup(caseId)
      setNotice(`WhatsApp group status: ${result.status}${result.error ? ` — ${result.error}` : ''}`)
      await refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'WhatsApp group creation could not be retried.')
    } finally {
      setBusyId('')
    }
  }

  const saveResources = async (event: FormEvent<HTMLFormElement>, item: FuneralCaseRecord) => {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    setBusyId(item.id)
    setError('')
    setNotice('')
    try {
      await updateCaseResources(item.id, {
        driverName: String(values.get('driverName') ?? ''),
        vehicleAssetId: String(values.get('vehicleAssetId') ?? '') || null,
        coffinInventoryItemId: String(values.get('coffinInventoryItemId') ?? '') || null,
      })
      setNotice(`Transport and coffin allocation saved for ${item.reference}.`)
      await refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Case resources could not be assigned.')
    } finally {
      setBusyId('')
    }
  }

  const createTask = async (event: FormEvent<HTMLFormElement>, item: FuneralCaseRecord) => {
    event.preventDefault()
    const formElement = event.currentTarget
    const values = new FormData(formElement)
    const localDueAt = String(values.get('dueAt') ?? '')
    const rawPriority = String(values.get('priority') ?? '')
    const priority = rawPriority === 'HIGH' || rawPriority === 'URGENT' ? rawPriority : 'NORMAL'
    setBusyId(item.id)
    setError('')
    setNotice('')
    try {
      const result = await assignFuneralTask(item.id, {
        assignedStaffUserId: String(values.get('assignedStaffUserId') ?? ''),
        title: String(values.get('title') ?? ''),
        description: String(values.get('description') ?? '').trim() || undefined,
        priority,
        dueAt: localDueAt ? new Date(localDueAt).toISOString() : undefined,
      })
      const staffDelivery = result.notification.staff
      const groupDelivery = result.notification.group
      const deliverySummary = [
        staffDelivery.status === 'sent' ? 'WhatsApp sent to staff' : staffDelivery.status === 'failed' ? `Staff WhatsApp failed: ${staffDelivery.detail}` : '',
        groupDelivery.status === 'sent' ? 'case group notified' : groupDelivery.status === 'failed' ? `Group notification failed: ${groupDelivery.detail}` : '',
      ].filter(Boolean).join(' · ')
      setNotice(`Task ${result.task.code} assigned to ${result.task.assignedTo.name}.${deliverySummary ? ` ${deliverySummary}.` : ''}`)
      formElement.reset()
      await refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The task could not be assigned.')
    } finally {
      setBusyId('')
    }
  }

  return (
    <Section containerClassName="cases-page">
      <div className="cases">
        <header className="page-head">
          <p className="eyebrow">Fidelity management · case coordination</p>
          <h1>Funeral cases</h1>
          <p className="muted page-head__lead">Review authenticated customer cases, assign a Fidelity coordinator and monitor consent-gated WhatsApp groups.</p>
        </header>
        {error && <p className="cases__error" role="alert">{error}</p>}
        {notice && <p className="cases__notice" role="status">{notice}</p>}
        {!cases.length && <div className="card cases__empty"><h2>No registered cases</h2><p>Cases submitted by signed-in customers will be listed here.</p></div>}
        <div className="cases__list">
          {cases.map((item) => (
            <article className="card cases__card" key={item.id}>
              <div className="cases__heading">
                <div><p className="eyebrow">{item.caseType === 'POLICY_COVERED' ? 'Policy-covered funeral' : 'Coverage consultation'}</p><h2>{item.reference}</h2></div>
                <span className="cases__status">{item.status.replaceAll('_', ' ').toLowerCase()}</span>
              </div>
              <p><strong>Reporter:</strong> {item.reporterName} · <RevealPhone entity="funeralCase" id={item.id} masked={item.contactPhone} /></p>
              {item.deceasedName && <p><strong>Deceased:</strong> {item.deceasedName} · {item.serviceLocation}</p>}
              {item.policyNumber && <p><strong>Policy:</strong> {item.policyNumber} · review: {item.coverageReviewStatus.toLowerCase()}</p>}
              {item.requestedPlan && <p><strong>Requested plan:</strong> {item.requestedPlan}</p>}
              <p><strong>Services:</strong> {item.requestedServices.join(', ')}</p>
              <div className="cases__assignment">
                <label className="field"><span className="field__label">Assigned Fidelity coordinator</span>
                  <select className="select" value={item.assignedStaff?.id ?? ''} disabled={busyId === item.id} onChange={(event) => void assign(item.id, event.target.value)}>
                    <option value="">Select a coordinator</option>
                    {staff.map((member) => <option key={member.id} value={member.id}>{member.name}{member.jobTitle ? ` · ${member.jobTitle}` : ''}</option>)}
                  </select>
                </label>
                <div className="cases__group-status">
                  <strong>WhatsApp group: {item.whatsappGroup?.status.toLowerCase() ?? 'missing'}</strong>
                  {item.whatsappGroup?.error && <span className="cases__error">{item.whatsappGroup.error}</span>}
                  {item.whatsappGroup?.status !== 'NOT_REQUESTED' && (item.whatsappGroup?.status !== 'ACTIVE' || Boolean(item.whatsappGroup.error)) && (
                    <button className="btn btn--outline" type="button" disabled={busyId === item.id} onClick={() => void retryGroup(item.id)}>{busyId === item.id ? 'Retrying…' : 'Retry group creation'}</button>
                  )}
                  {item.whatsappGroup?.status === 'ACTIVE' && <span>Members: {item.whatsappGroup.participants.map((participant) => `${participant.name} (${participant.role.toLowerCase()})`).join(', ')}</span>}
                </div>
              </div>
              {item.livestream && (user?.id === item.assignedStaff?.id && canViewStream ? (
                <details
                  className="cases__feedback-disclosure"
                  open={coverageCase === item.id}
                  onToggle={(event) => {
                    const isOpen = event.currentTarget.open
                    setCoverageCase((current) => isOpen ? item.id : current === item.id ? '' : current)
                  }}
                >
                  <summary>Funeral livestream request</summary>
                  {coverageCase === item.id && <CoordinatorLivestreamPanel caseId={item.id} canEdit={canEditStream} />}
                </details>
              ) : (
                <p>Livestream coverage requested. The assigned Fidelity coordinator can manage it with streaming permissions.</p>
              ))}
              <details
                className="cases__feedback-disclosure"
                open={feedbackCase === item.id}
                onToggle={(event) => {
                  const isOpen = event.currentTarget.open
                  setFeedbackCase((current) => isOpen ? item.id : current === item.id ? '' : current)
                }}
              >
                <summary>After-funeral survey results</summary>
                {feedbackCase === item.id && <FuneralFeedbackResults caseId={item.id} />}
              </details>
              <section className="cases__group cases__task-board" aria-label={`Staff tasks for ${item.reference}`}>
                <div className="cases__task-heading">
                  <div><h3>Assigned staff tasks</h3><p className="muted">Task status is shared with the staff member, case group and customer tracker.</p></div>
                  <span>{item.tasks?.length ?? 0} tasks</span>
                </div>
                {item.tasks?.length
                  ? <ol className="cases__tasks">
                    {item.tasks.map((task) => (
                      <li key={task.id}>
                        <div className="cases__task-title">
                          <div><strong>{task.title}</strong><small>{task.code} · {task.assignedTo?.name ?? 'Assigned staff'}</small></div>
                          <span className={`cases__task-status cases__task-status--${task.status.toLowerCase()}`}>{task.status.replaceAll('_', ' ').toLowerCase()}</span>
                        </div>
                        {task.description && <p>{task.description}</p>}
                        <small className="muted">
                          {task.priority ? `${task.priority.toLowerCase()} priority` : ''}
                          {task.dueAt ? ` · Due ${new Date(task.dueAt).toLocaleString('en-GB')}` : ''}
                          {` · Updated ${new Date(task.updatedAt).toLocaleString('en-GB')}`}
                        </small>
                        {task.updates?.length ? <details className="cases__task-history">
                          <summary>Progress history ({task.updates.length})</summary>
                          <ul>{task.updates.map((update) => (
                            <li key={update.id}>
                              <strong>{update.author}</strong> · {update.status.replaceAll('_', ' ').toLowerCase()} · {new Date(update.createdAt).toLocaleString('en-GB')}
                              {update.note && <span> — {update.note}</span>}
                              <small>{update.source.toLowerCase()}</small>
                            </li>
                          ))}</ul>
                        </details> : null}
                      </li>
                    ))}
                  </ol>
                  : <p className="muted">No staff tasks have been assigned to this case yet.</p>}
                {item.id.startsWith('fc-')
                  ? <p className="muted">Task assignment is available for live registered cases.</p>
                  : <form className="cases__task-form" onSubmit={(event) => void createTask(event, item)}>
                    <label className="field"><span className="field__label">Assign to staff</span>
                      <select className="select" name="assignedStaffUserId" required defaultValue="">
                        <option value="" disabled>Select staff member</option>
                        {staff.map((member) => <option key={member.id} value={member.id}>{member.name}{member.jobTitle ? ` · ${member.jobTitle}` : ''}</option>)}
                      </select>
                    </label>
                    <label className="field"><span className="field__label">Task</span><input className="input" name="title" required minLength={3} maxLength={160} placeholder="e.g. Confirm hearse and driver readiness" /></label>
                    <label className="field"><span className="field__label">Instructions</span><textarea className="input" name="description" rows={2} maxLength={1000} placeholder="Add any details the staff member needs." /></label>
                    <label className="field"><span className="field__label">Due by</span><input className="input" name="dueAt" type="datetime-local" /></label>
                    <label className="field"><span className="field__label">Priority</span>
                      <select className="select" name="priority" defaultValue="NORMAL">
                        <option value="NORMAL">Normal</option><option value="HIGH">High</option><option value="URGENT">Urgent</option>
                      </select>
                    </label>
                    <button className="btn btn--primary" type="submit" disabled={busyId === item.id || staff.length === 0}>
                      {busyId === item.id ? 'Assigning…' : 'Assign task & notify'}
                    </button>
                  </form>}
              </section>
              <section className="cases__group" aria-label="Transport and coffin allocation">
                <h3>Driver, vehicle &amp; coffin</h3>
                {item.resources && <p className="muted">
                  Current allocation: {item.resources.driverName || 'No driver'}
                  {item.resources.vehicle ? ` · ${item.resources.vehicle.name} (${item.resources.vehicle.assetCode})` : ''}
                  {item.resources.coffin ? ` · ${item.resources.coffin.name} (${item.resources.coffin.itemCode})` : ''}
                </p>}
                {item.id.startsWith('fc-')
                  ? <p className="muted">Resource allocation is available after this case is registered in the live system.</p>
                  : <form className="cases__resource-form" onSubmit={(event) => void saveResources(event, item)}>
                    <label className="field"><span className="field__label">Assigned driver</span><input className="input" name="driverName" maxLength={120} defaultValue={item.resources?.driverName ?? ''} /></label>
                    <label className="field"><span className="field__label">Vehicle</span>
                      <select className="select" name="vehicleAssetId" defaultValue={item.resources?.vehicle?.id ?? ''}>
                        <option value="">No vehicle</option>
                        {resources.assets.filter((asset) => asset.category === 'Vehicle').map((asset) => (
                          <option key={asset.id} value={asset.id} disabled={!asset.available && asset.id !== item.resources?.vehicle?.id}>
                            {asset.name} · {asset.assetCode}{asset.available ? '' : asset.assignedCaseReference
                              ? ` · assigned to ${asset.assignedCaseReference}`
                              : asset.isCleared
                                ? ` · ${asset.status.toLowerCase()}`
                                : ` · ${asset.inspectionStatus.toLowerCase().replaceAll('_', ' ')} — clearance required`}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field"><span className="field__label">Coffin from inventory</span>
                      <select className="select" name="coffinInventoryItemId" defaultValue={item.resources?.coffin?.id ?? ''}>
                        <option value="">No coffin allocated</option>
                        {resources.inventory.filter((stock) => stock.category === 'COFFIN' && ((stock.status === 'ACTIVE' && stock.available > 0) || stock.id === item.resources?.coffin?.id)).map((stock) => (
                          <option key={stock.id} value={stock.id}>
                            {stock.name} · {stock.itemCode}{stock.id === item.resources?.coffin?.id ? ' · allocated to this case' : ` · ${stock.available} available`}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button className="btn btn--outline" type="submit" disabled={busyId === item.id}>
                      {busyId === item.id ? 'Saving…' : 'Save allocation'}
                    </button>
                    <small className="muted">Allocating a new coffin reserves one unit from available stock. Clearing or changing the allocation returns the previous unit.</small>
                    <small className="muted">Only active vehicles with approved inspection, a passed quality test, and three approval-document references can be assigned.</small>
                  </form>}
              </section>
            </article>
          ))}
        </div>
      </div>
    </Section>
  )
}

export default AdminCasesPage
