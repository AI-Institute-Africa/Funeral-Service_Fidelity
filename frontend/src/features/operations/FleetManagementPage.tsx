import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '@/components/ui/Icon'
import { Section } from '@/components/ui/Section'
import { paths } from '@/config/routes'
import RiftsWorkflowLinks from './RiftsWorkflowLinks'
import {
  addAssetMaintenance,
  createFuneralAsset,
  getAdminResourceCatalog,
  updateFuneralAsset,
  type FuneralAssetRecord,
  type ResourceCatalog,
} from './resource-api'
import './fleet.css'

type FleetFilter = 'ALL' | 'READY' | 'ASSIGNED' | 'MAINTENANCE' | 'CLEARANCE'

const emptyCatalog: ResourceCatalog = { assets: [], inventory: [], goodsReceived: [], movements: [], issues: [] }
const dateValue = (value: string | null) => value ? new Date(value).toLocaleDateString() : 'Not recorded'
const today = () => new Date().toISOString().slice(0, 10)
const value = (form: FormData, key: string) => String(form.get(key) ?? '').trim()
const optionalValue = (form: FormData, key: string) => value(form, key) || undefined

function isServiceDue(asset: FuneralAssetRecord): boolean {
  const now = new Date()
  now.setHours(0, 0, 0, 0)
  return asset.maintenanceLogs.some((log) => {
    if (log.status === 'OVERDUE') return true
    if (log.status === 'COMPLETED') return false
    const scheduled = new Date(log.scheduledAt)
    scheduled.setHours(0, 0, 0, 0)
    return scheduled <= now
  })
}

function FleetManagementPage() {
  const [catalog, setCatalog] = useState<ResourceCatalog>(emptyCatalog)
  const [filter, setFilter] = useState<FleetFilter>('ALL')
  const [query, setQuery] = useState('')
  const [showRegistration, setShowRegistration] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const refresh = async () => setCatalog(await getAdminResourceCatalog())

  useEffect(() => {
    void Promise.resolve().then(refresh).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Fleet records could not be loaded.'))
  }, [])

  const vehicles = useMemo(() => catalog.assets
    .filter((asset) => asset.category.toLowerCase() === 'vehicle')
    .filter((asset) => `${asset.assetCode} ${asset.name} ${asset.department ?? ''} ${asset.assignedCaseReference ?? ''}`.toLowerCase().includes(query.toLowerCase()))
    .filter((asset) => {
      if (filter === 'READY') return asset.available
      if (filter === 'ASSIGNED') return Boolean(asset.assignedCaseReference)
      if (filter === 'MAINTENANCE') return asset.status === 'MAINTENANCE' || isServiceDue(asset)
      if (filter === 'CLEARANCE') return asset.status === 'ACTIVE' && !asset.isCleared
      return true
    })
    .sort((a, b) => a.name.localeCompare(b.name)), [catalog.assets, filter, query])
  const fleet = catalog.assets.filter((asset) => asset.category.toLowerCase() === 'vehicle')
  const readyCount = fleet.filter((asset) => asset.available).length
  const assignedCount = fleet.filter((asset) => Boolean(asset.assignedCaseReference)).length
  const workshopCount = fleet.filter((asset) => asset.status === 'MAINTENANCE' || isServiceDue(asset)).length
  const clearanceCount = fleet.filter((asset) => asset.status === 'ACTIVE' && !asset.isCleared).length
  const serviceDue = fleet.filter(isServiceDue).length

  const runAction = async (action: () => Promise<unknown>, message: string): Promise<boolean> => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await action()
      await refresh()
      setNotice(message)
      return true
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The fleet update could not be completed.')
      return false
    } finally {
      setBusy(false)
    }
  }

  const registerVehicle = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    const saved = await runAction(() => createFuneralAsset({
      assetCode: value(form, 'assetCode'),
      name: value(form, 'name'),
      category: 'Vehicle',
      description: optionalValue(form, 'description'),
      department: optionalValue(form, 'department'),
      acquisitionDate: optionalValue(form, 'acquisitionDate') ?? null,
      acquisitionCost: Number(form.get('acquisitionCost')) || 0,
      unitCost: Number(form.get('acquisitionCost')) || 0,
      usefulLifeYears: Number(form.get('usefulLifeYears')) || 0,
      quantityExpected: 1,
      quantityDelivered: 1,
      supplierName: optionalValue(form, 'supplierName'),
      procurementReference: optionalValue(form, 'procurementReference'),
    }), 'Vehicle registered. Complete its inspection and clearance before dispatch.')
    if (saved) {
      formElement.reset()
      setShowRegistration(false)
    }
  }

  const saveInspection = async (event: FormEvent<HTMLFormElement>, asset: FuneralAssetRecord) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    await runAction(() => updateFuneralAsset(asset.id, {
      inspectionStatus: value(form, 'inspectionStatus') as FuneralAssetRecord['inspectionStatus'],
      technicianName: optionalValue(form, 'technicianName') ?? null,
      inspectionDate: optionalValue(form, 'inspectionDate') ?? null,
      inspectionNotes: optionalValue(form, 'inspectionNotes') ?? null,
      qualityTestPassed: form.get('qualityTestPassed') === 'on',
      approvalDocument1: optionalValue(form, 'approvalDocument1') ?? null,
      approvalDocument2: optionalValue(form, 'approvalDocument2') ?? null,
      approvalDocument3: optionalValue(form, 'approvalDocument3') ?? null,
    }), 'Vehicle inspection record saved.')
  }

  const saveMaintenance = async (event: FormEvent<HTMLFormElement>, asset: FuneralAssetRecord) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    await runAction(() => addAssetMaintenance(asset.id, {
      description: value(form, 'description'),
      scheduledAt: value(form, 'scheduledAt'),
      performedAt: optionalValue(form, 'performedAt') ?? null,
      cost: Number(form.get('cost')) || 0,
      status: value(form, 'status') as 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'OVERDUE',
      performedBy: optionalValue(form, 'performedBy'),
    }), 'Maintenance entry added to the vehicle history.')
  }

  const toggleWorkshopStatus = (asset: FuneralAssetRecord) => {
    const nextStatus: FuneralAssetRecord['status'] = asset.status === 'MAINTENANCE' ? 'ACTIVE' : 'MAINTENANCE'
    void runAction(() => updateFuneralAsset(asset.id, { status: nextStatus }), nextStatus === 'MAINTENANCE'
      ? 'Vehicle moved to maintenance.'
      : 'Vehicle returned to the active fleet.')
  }

  const filters: Array<{ id: FleetFilter; label: string; count: number }> = [
    { id: 'ALL', label: 'All vehicles', count: fleet.length },
    { id: 'READY', label: 'Ready', count: readyCount },
    { id: 'ASSIGNED', label: 'On assignment', count: assignedCount },
    { id: 'MAINTENANCE', label: 'Service', count: workshopCount },
    { id: 'CLEARANCE', label: 'Needs clearance', count: clearanceCount },
  ]

  return (
    <Section containerClassName="cases-page">
      <div className="fleet">
        <header className="page-head page-head--row fleet__page-head">
          <div>
            <p className="eyebrow">Transport operations · Fidelity fleet</p>
            <h1>Fleet management</h1>
            <p className="muted page-head__lead">Keep every vehicle safe, cleared and ready to serve families across their most important journeys.</p>
          </div>
          <div className="fleet__header-actions">
            <Link className="btn btn--outline" to={paths.portalFuneralCases}>View case assignments <Icon name="arrow-right" size={17} /></Link>
            <button className="btn btn--primary" type="button" aria-expanded={showRegistration} aria-controls="fleet-registration" onClick={() => setShowRegistration((shown) => !shown)}>
              <Icon name={showRegistration ? 'minus' : 'plus'} size={18} />
              {showRegistration ? 'Close form' : 'Register vehicle'}
            </button>
          </div>
        </header>

        <RiftsWorkflowLinks />
        {error && <p className="cases__error" role="alert">{error}</p>}
        {notice && <p className="cases__notice" role="status">{notice}</p>}

        <section className="fleet__welcome" aria-label="Fleet overview">
          <div className="fleet__welcome-copy">
            <span className="fleet__welcome-label"><span className="fleet__live-dot" /> LIVE FLEET OVERVIEW</span>
            <h2>Every journey, <em>well cared for.</em></h2>
            <p>Dispatch-ready transport, clear service priorities and vehicle compliance — all in one place.</p>
          </div>
          <div className="fleet__welcome-stat">
            <span>Ready for dispatch</span>
            <strong>{readyCount}<small> / {fleet.length}</small></strong>
            <span className="fleet__welcome-foot"><Icon name="check" size={15} /> Cleared and available</span>
          </div>
          <div className="fleet__welcome-art" aria-hidden="true">
            <Icon name="truck" size={116} />
            <span>FIDELITY · ON THE MOVE</span>
          </div>
        </section>

        <section className="fleet__metrics" aria-label="Fleet statistics">
          <button className={`fleet__metric${filter === 'READY' ? ' is-selected' : ''}`} type="button" onClick={() => setFilter(filter === 'READY' ? 'ALL' : 'READY')}>
            <span className="fleet__metric-icon fleet__metric-icon--ready"><Icon name="check" size={19} /></span>
            <span className="fleet__metric-copy"><span>Ready to dispatch</span><strong>{readyCount}</strong><small>Cleared &amp; available</small></span>
            <Icon name="arrow-right" size={17} />
          </button>
          <button className={`fleet__metric${filter === 'ASSIGNED' ? ' is-selected' : ''}`} type="button" onClick={() => setFilter(filter === 'ASSIGNED' ? 'ALL' : 'ASSIGNED')}>
            <span className="fleet__metric-icon fleet__metric-icon--assigned"><Icon name="map" size={19} /></span>
            <span className="fleet__metric-copy"><span>On assignment</span><strong>{assignedCount}</strong><small>Active funeral cases</small></span>
            <Icon name="arrow-right" size={17} />
          </button>
          <button className={`fleet__metric${filter === 'MAINTENANCE' ? ' is-selected' : ''}`} type="button" onClick={() => setFilter(filter === 'MAINTENANCE' ? 'ALL' : 'MAINTENANCE')}>
            <span className="fleet__metric-icon fleet__metric-icon--service"><Icon name="clock" size={19} /></span>
            <span className="fleet__metric-copy"><span>Service attention</span><strong>{workshopCount}</strong><small>{serviceDue} due or overdue</small></span>
            <Icon name="arrow-right" size={17} />
          </button>
          <button className={`fleet__metric${filter === 'CLEARANCE' ? ' is-selected' : ''}`} type="button" onClick={() => setFilter(filter === 'CLEARANCE' ? 'ALL' : 'CLEARANCE')}>
            <span className="fleet__metric-icon fleet__metric-icon--clearance"><Icon name="alert" size={19} /></span>
            <span className="fleet__metric-copy"><span>Needs clearance</span><strong>{clearanceCount}</strong><small>Inspection action required</small></span>
            <Icon name="arrow-right" size={17} />
          </button>
        </section>

        {showRegistration && (
          <section className="fleet__registration card" id="fleet-registration">
            <div className="fleet__section-heading">
              <div><p className="eyebrow">Add to your transport team</p><h2>Register a vehicle</h2></div>
              <span className="fleet__registration-note"><Icon name="shield" size={17} /> New vehicles require inspection before dispatch.</span>
            </div>
            <form className="fleet__form" onSubmit={(event) => void registerVehicle(event)}>
              <label className="field"><span className="field__label">Fleet / registration number</span><input className="input" name="assetCode" required maxLength={100} placeholder="e.g. AFM 4821" /></label>
              <label className="field"><span className="field__label">Vehicle name</span><input className="input" name="name" required maxLength={250} placeholder="e.g. Toyota Hiace" /></label>
              <label className="field"><span className="field__label">Branch / department</span><input className="input" name="department" maxLength={120} placeholder="e.g. Harare" /></label>
              <label className="field"><span className="field__label">Acquisition date</span><input className="input" name="acquisitionDate" type="date" /></label>
              <label className="field"><span className="field__label">Acquisition cost</span><input className="input" name="acquisitionCost" type="number" min="0" step="0.01" defaultValue="0" /></label>
              <label className="field"><span className="field__label">Useful life (years)</span><input className="input" name="usefulLifeYears" type="number" min="0" max="100" defaultValue="0" /></label>
              <label className="field"><span className="field__label">Supplier</span><input className="input" name="supplierName" maxLength={250} /></label>
              <label className="field"><span className="field__label">Procurement reference</span><input className="input" name="procurementReference" maxLength={120} /></label>
              <label className="field fleet__form-wide"><span className="field__label">Vehicle notes</span><textarea className="input" name="description" rows={2} maxLength={2000} placeholder="Model, seating, or other identifying details" /></label>
              <div className="fleet__form-actions fleet__form-wide"><button className="btn btn--primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Add vehicle to fleet'}</button><button className="btn btn--outline" type="button" onClick={() => setShowRegistration(false)}>Cancel</button></div>
            </form>
          </section>
        )}

        <section className="fleet__section" aria-labelledby="fleet-vehicles-title">
          <div className="fleet__section-heading">
            <div><p className="eyebrow">Vehicles &amp; dispatch</p><h2 id="fleet-vehicles-title">Your fleet <span>{fleet.length}</span></h2></div>
            <label className="fleet__search"><Icon name="map" size={17} /><span className="sr-only">Search fleet</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name, plate or case…" /></label>
          </div>

          <div className="fleet__filters" role="group" aria-label="Filter vehicles">
            {filters.map((item) => <button key={item.id} className={`fleet__filter${filter === item.id ? ' is-active' : ''}`} type="button" onClick={() => setFilter(item.id)}>{item.label}<span>{item.count}</span></button>)}
          </div>

          <div className="fleet__vehicle-list">
            {vehicles.map((asset) => {
              const status = asset.assignedCaseReference
                ? { label: 'On assignment', tone: 'assigned' }
                : asset.status === 'RETIRED'
                  ? { label: 'Retired', tone: 'retired' }
                  : asset.status === 'MAINTENANCE'
                    ? { label: 'In workshop', tone: 'service' }
                    : isServiceDue(asset)
                      ? { label: 'Service due', tone: 'service' }
                      : asset.isCleared
                        ? { label: 'Ready', tone: 'ready' }
                        : { label: 'Needs clearance', tone: 'clearance' }
              const nextService = asset.maintenanceLogs.find((log) => log.status !== 'COMPLETED')
              return (
                <article className="fleet__vehicle card" key={asset.id}>
                  <div className="fleet__vehicle-main">
                    <span className={`fleet__vehicle-icon fleet__vehicle-icon--${status.tone}`}><Icon name="truck" size={27} /></span>
                    <div className="fleet__vehicle-name">
                      <div className="fleet__vehicle-kicker"><span>{asset.assetCode}</span><span className={`fleet__status fleet__status--${status.tone}`}><i />{status.label}</span></div>
                      <h3>{asset.name}</h3>
                      <p>{asset.department || 'Branch not assigned'}{asset.description ? ` · ${asset.description}` : ''}</p>
                    </div>
                    <div className="fleet__assignment">
                      <span>{asset.assignedCaseReference ? 'CURRENT ASSIGNMENT' : 'LATEST SERVICE'}</span>
                      <strong>{asset.assignedCaseReference || nextService?.description || 'No upcoming service'}</strong>
                      <small>{asset.assignedCaseReference
                        ? asset.assignedDriverName || 'Driver not assigned'
                        : nextService ? `${dateValue(nextService.scheduledAt)} · ${nextService.status.toLowerCase().replaceAll('_', ' ')}` : `Acquired ${dateValue(asset.acquisitionDate)}`}</small>
                    </div>
                    <div className="fleet__vehicle-actions">
                      {!asset.assignedCaseReference && asset.status !== 'RETIRED' && <button className="btn btn--outline" type="button" disabled={busy} onClick={() => toggleWorkshopStatus(asset)}>{asset.status === 'MAINTENANCE' ? 'Return to service' : 'Move to workshop'}</button>}
                      <Link className="fleet__case-link" to={paths.portalFuneralCases}>Manage assignments <Icon name="arrow-right" size={16} /></Link>
                    </div>
                  </div>

                  <div className="fleet__vehicle-meta">
                    <span><small>Inspection</small><strong>{asset.isCleared ? 'Quality cleared' : asset.inspectionStatus.toLowerCase().replaceAll('_', ' ')}</strong></span>
                    <span><small>Technician</small><strong>{asset.technicianName || 'Not recorded'}</strong></span>
                    <span><small>Last inspection</small><strong>{dateValue(asset.inspectionDate)}</strong></span>
                    <span><small>Maintenance entries</small><strong>{asset.maintenanceLogs.length} recorded</strong></span>
                  </div>

                  <div className="fleet__vehicle-details">
                    <details>
                      <summary><Icon name="shield" size={16} /> Inspection &amp; clearance</summary>
                      <form className="fleet__form fleet__detail-form" onSubmit={(event) => void saveInspection(event, asset)}>
                        <label className="field"><span className="field__label">Inspection status</span><select className="select" name="inspectionStatus" defaultValue={asset.inspectionStatus}><option value="PENDING_INSPECTION">Pending inspection</option><option value="TESTING_IN_PROGRESS">Testing in progress</option><option value="QUALITY_APPROVED">Quality approved</option><option value="REJECTED">Rejected</option></select></label>
                        <label className="field"><span className="field__label">Technician / inspector</span><input className="input" name="technicianName" defaultValue={asset.technicianName ?? ''} maxLength={120} /></label>
                        <label className="field"><span className="field__label">Inspection date</span><input className="input" name="inspectionDate" type="date" defaultValue={asset.inspectionDate?.slice(0, 10) ?? ''} /></label>
                        <label className="field fleet__checkbox"><input type="checkbox" name="qualityTestPassed" defaultChecked={asset.qualityTestPassed} /><span>Safety / quality test passed</span></label>
                        <label className="field"><span className="field__label">Approval document 1</span><input className="input" name="approvalDocument1" defaultValue={asset.approvalDocument1 ?? ''} maxLength={250} /></label>
                        <label className="field"><span className="field__label">Approval document 2</span><input className="input" name="approvalDocument2" defaultValue={asset.approvalDocument2 ?? ''} maxLength={250} /></label>
                        <label className="field"><span className="field__label">Approval document 3</span><input className="input" name="approvalDocument3" defaultValue={asset.approvalDocument3 ?? ''} maxLength={250} /></label>
                        <label className="field fleet__form-wide"><span className="field__label">Inspection notes</span><textarea className="input" name="inspectionNotes" rows={2} defaultValue={asset.inspectionNotes ?? ''} maxLength={2000} /></label>
                        <p className="fleet__form-hint fleet__form-wide">Dispatch clearance requires quality approval, a passed test and all three document references.</p>
                        <button className="btn btn--primary fleet__form-wide" type="submit" disabled={busy}>Save inspection</button>
                      </form>
                    </details>
                    <details>
                      <summary><Icon name="clock" size={16} /> Service history &amp; schedule</summary>
                      <div className="fleet__service-history">
                        {asset.maintenanceLogs.length ? asset.maintenanceLogs.map((entry) => <p key={entry.id}><span>{dateValue(entry.scheduledAt)}</span><strong>{entry.description}</strong><small>{entry.status.toLowerCase().replaceAll('_', ' ')}{entry.performedBy ? ` · ${entry.performedBy}` : ''}</small></p>) : <p className="fleet__no-history">No service visits yet. Add the first planned or completed maintenance entry below.</p>}
                      </div>
                      <form className="fleet__form fleet__detail-form" onSubmit={(event) => void saveMaintenance(event, asset)}>
                        <label className="field fleet__form-wide"><span className="field__label">Work / service description</span><input className="input" name="description" required maxLength={1000} placeholder="e.g. Routine service and safety check" /></label>
                        <label className="field"><span className="field__label">Scheduled date</span><input className="input" name="scheduledAt" type="date" defaultValue={today()} required /></label>
                        <label className="field"><span className="field__label">Service status</span><select className="select" name="status"><option value="SCHEDULED">Scheduled</option><option value="IN_PROGRESS">In progress</option><option value="COMPLETED">Completed</option><option value="OVERDUE">Overdue</option></select></label>
                        <label className="field"><span className="field__label">Completed date</span><input className="input" name="performedAt" type="date" /></label>
                        <label className="field"><span className="field__label">Service cost</span><input className="input" name="cost" type="number" min="0" step="0.01" defaultValue="0" /></label>
                        <label className="field"><span className="field__label">Technician / provider</span><input className="input" name="performedBy" maxLength={120} /></label>
                        <button className="btn btn--primary fleet__form-wide" type="submit" disabled={busy}>Save service entry</button>
                      </form>
                    </details>
                  </div>
                </article>
              )
            })}
            {!vehicles.length && (
              <div className="fleet__empty card">
                <span className="fleet__empty-icon"><Icon name="truck" size={30} /></span>
                <h3>{fleet.length ? 'No vehicles match this view' : 'Your fleet starts here'}</h3>
                <p>{fleet.length ? 'Try another status filter or search term.' : 'Register your first vehicle to track inspections, maintenance and case assignments in one place.'}</p>
                {!fleet.length && <button className="btn btn--primary" type="button" onClick={() => setShowRegistration(true)}>Register first vehicle <Icon name="arrow-right" size={16} /></button>}
              </div>
            )}
          </div>
        </section>
        <footer className="fleet__footer"><Icon name="shield" size={16} /><span>Vehicle case assignment is limited to active, quality-cleared vehicles. All updates are recorded in the Fidelity asset register.</span><Link to={paths.portalAssetsInventory}>Open asset register</Link></footer>
      </div>
    </Section>
  )
}

export default FleetManagementPage
