import RiftsWorkflowLinks from './RiftsWorkflowLinks'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Section } from '@/components/ui/Section'
import {
  addAssetDocument,
  addAssetCustody,
  addAssetMaintenance,
  adjustInventory,
  createFuneralAsset,
  createFuneralInventoryItem,
  getAdminResourceCatalog,
  issueInventory,
  receiveGoods,
  updateFuneralAsset,
  updateFuneralInventoryItem,
  type FuneralAssetRecord,
  type FuneralInventoryRecord,
  type ResourceCatalog,
} from './resource-api'
import './cases.css'

type ResourceTab = 'assets' | 'inventory' | 'receiving' | 'issues' | 'ledger'
const tabs: Array<{ id: ResourceTab; label: string }> = [
  { id: 'assets', label: 'Asset register' },
  { id: 'inventory', label: 'Stores & stock' },
  { id: 'receiving', label: 'Goods received' },
  { id: 'issues', label: 'Issues register' },
  { id: 'ledger', label: 'Stock cards' },
]

const today = () => new Date().toISOString().slice(0, 10)
const formValue = (form: FormData, key: string) => String(form.get(key) ?? '').trim()
const optionalValue = (form: FormData, key: string) => formValue(form, key) || undefined
const formatDate = (value: string | null) => value ? new Date(value).toLocaleDateString() : '—'
const formatAmount = (value: string | number) => new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
}).format(Number(value) || 0)
const titleCase = (value: string) => value.toLowerCase().replaceAll('_', ' ')
const serialList = (value: string) => value.split(/[\n,]+/).map((serial) => serial.trim()).filter(Boolean)

function AssetInventoryPage() {
  const [catalog, setCatalog] = useState<ResourceCatalog>({ assets: [], inventory: [], goodsReceived: [], movements: [], issues: [] })
  const [tab, setTab] = useState<ResourceTab>('assets')
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  const refresh = async () => setCatalog(await getAdminResourceCatalog())

  useEffect(() => {
    void Promise.resolve().then(refresh).catch((caught: unknown) => {
      setError(caught instanceof Error ? caught.message : 'Asset and inventory records could not be loaded.')
    })
  }, [])

  const filteredAssets = useMemo(() => catalog.assets.filter((asset) =>
    `${asset.assetCode} ${asset.name} ${asset.category} ${asset.department ?? ''}`.toLowerCase().includes(query.toLowerCase()),
  ), [catalog.assets, query])
  const filteredInventory = useMemo(() => catalog.inventory.filter((item) =>
    `${item.itemCode} ${item.name} ${item.category} ${item.locationBin ?? ''}`.toLowerCase().includes(query.toLowerCase()),
  ), [catalog.inventory, query])

  const runAction = async (action: () => Promise<unknown>, successMessage: string) => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await action()
      setNotice(successMessage)
      await refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The requested operation could not be completed.')
    } finally {
      setBusy(false)
    }
  }

  const saveAsset = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const element = event.currentTarget
    const form = new FormData(element)
    await runAction(() => createFuneralAsset({
      assetCode: formValue(form, 'assetCode'),
      name: formValue(form, 'name'),
      category: formValue(form, 'category'),
      description: optionalValue(form, 'description'),
      department: optionalValue(form, 'department'),
      acquisitionDate: optionalValue(form, 'acquisitionDate'),
      unitCost: Number(form.get('unitCost')) || 0,
      acquisitionCost: Number(form.get('acquisitionCost')) || 0,
      usefulLifeYears: Number(form.get('usefulLifeYears')) || 0,
      quantityExpected: form.get('quantityExpected') ? Number(form.get('quantityExpected')) : null,
      quantityDelivered: Number(form.get('quantityDelivered')) || 0,
      supplierName: optionalValue(form, 'supplierName'),
      deliveryNoteNumber: optionalValue(form, 'deliveryNoteNumber'),
      invoiceNumber: optionalValue(form, 'invoiceNumber'),
      procurementReference: optionalValue(form, 'procurementReference'),
      serialNumbers: serialList(formValue(form, 'serialNumbers')),
    }), 'Asset registered. Complete inspection and clearance before assigning it to a case.')
    element.reset()
  }

  const saveInventory = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const element = event.currentTarget
    const form = new FormData(element)
    await runAction(() => createFuneralInventoryItem({
      itemCode: formValue(form, 'itemCode'),
      name: formValue(form, 'name'),
      category: formValue(form, 'category') === 'COFFIN' ? 'COFFIN' : 'OTHER',
      unit: formValue(form, 'unit') || 'each',
      quantityOnHand: Number(form.get('quantityOnHand')) || 0,
      reorderLevel: Number(form.get('reorderLevel')) || 0,
      description: optionalValue(form, 'description'),
      locationBin: optionalValue(form, 'locationBin'),
      supplierName: optionalValue(form, 'supplierName'),
      unitCost: Number(form.get('unitCost')) || 0,
    }), 'Inventory item registered with an opening balance on its stock card.')
    element.reset()
  }

  const saveInspection = async (event: FormEvent<HTMLFormElement>, asset: FuneralAssetRecord) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const status = formValue(form, 'inspectionStatus') as FuneralAssetRecord['inspectionStatus']
    await runAction(() => updateFuneralAsset(asset.id, {
      inspectionStatus: status,
      technicianName: optionalValue(form, 'technicianName') ?? null,
      inspectionDate: optionalValue(form, 'inspectionDate') ?? null,
      inspectionNotes: optionalValue(form, 'inspectionNotes') ?? null,
      qualityTestPassed: form.get('qualityTestPassed') === 'on',
      approvalDocument1: optionalValue(form, 'approvalDocument1') ?? null,
      approvalDocument2: optionalValue(form, 'approvalDocument2') ?? null,
      approvalDocument3: optionalValue(form, 'approvalDocument3') ?? null,
    }), 'Inspection and clearance details saved.')
  }

  const saveGoodsReceived = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const element = event.currentTarget
    const form = new FormData(element)
    const selection = formValue(form, 'resource')
    const isAsset = selection.startsWith('asset:')
    const selectedId = selection.slice(selection.indexOf(':') + 1)
    await runAction(() => receiveGoods({
      receivedAt: formValue(form, 'receivedAt'),
      goodsReceived: formValue(form, 'goodsReceived'),
      supplier: formValue(form, 'supplier'),
      quantity: Number(form.get('quantity')),
      quantityExpected: form.get('quantityExpected') ? Number(form.get('quantityExpected')) : undefined,
      purchaseOrder: formValue(form, 'purchaseOrder'),
      binLocation: optionalValue(form, 'binLocation'),
      receiver: formValue(form, 'receiver'),
      checker: formValue(form, 'checker'),
      crossReference: optionalValue(form, 'crossReference'),
      remarks: optionalValue(form, 'remarks'),
      serialNumbers: serialList(formValue(form, 'serialNumbers')),
      ...(isAsset ? { assetId: selectedId } : { inventoryItemId: selectedId }),
    }), 'Goods received and the linked register/stock card updated.')
    element.reset()
  }

  const saveIssue = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const element = event.currentTarget
    const form = new FormData(element)
    await runAction(() => issueInventory({
      issuedAt: formValue(form, 'issuedAt'),
      urgency: formValue(form, 'urgency') as 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT',
      targetDate: optionalValue(form, 'targetDate') ?? null,
      quantity: Number(form.get('quantity')),
      requestingLocation: formValue(form, 'requestingLocation'),
      locationReference: optionalValue(form, 'locationReference'),
      issuer: formValue(form, 'issuer'),
      receiverDetails: formValue(form, 'receiverDetails'),
      remarks: optionalValue(form, 'remarks'),
      inventoryItemId: formValue(form, 'inventoryItemId'),
    }), 'Issue recorded and stock balance reduced.')
    element.reset()
  }

  const saveAdjustment = async (event: FormEvent<HTMLFormElement>, item: FuneralInventoryRecord) => {
    event.preventDefault()
    const element = event.currentTarget
    const form = new FormData(element)
    await runAction(() => adjustInventory(item.id, {
      occurredAt: formValue(form, 'occurredAt'),
      quantity: Number(form.get('quantity')),
      direction: formValue(form, 'direction') as 'INCREASE' | 'DECREASE',
      reason: formValue(form, 'reason'),
    }), 'Stock adjustment posted to the item stock card.')
    element.reset()
  }

  const saveMaintenance = async (event: FormEvent<HTMLFormElement>, asset: FuneralAssetRecord) => {
    event.preventDefault()
    const element = event.currentTarget
    const form = new FormData(element)
    await runAction(() => addAssetMaintenance(asset.id, {
      description: formValue(form, 'description'),
      scheduledAt: formValue(form, 'scheduledAt'),
      performedAt: optionalValue(form, 'performedAt') ?? null,
      cost: Number(form.get('cost')) || 0,
      status: formValue(form, 'status') as 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'OVERDUE',
      performedBy: optionalValue(form, 'performedBy'),
    }), 'Maintenance record added.')
    element.reset()
  }

  const saveCustody = async (event: FormEvent<HTMLFormElement>, asset: FuneralAssetRecord) => {
    event.preventDefault()
    const element = event.currentTarget
    const form = new FormData(element)
    await runAction(() => addAssetCustody(asset.id, {
      custodian: formValue(form, 'custodian'),
      issueDate: formValue(form, 'issueDate'),
      returnDate: optionalValue(form, 'returnDate') ?? null,
      location: optionalValue(form, 'location'),
      notes: optionalValue(form, 'notes'),
    }), 'Custody record added.')
    element.reset()
  }

  const saveAssetDocument = async (event: FormEvent<HTMLFormElement>, asset: FuneralAssetRecord) => {
    event.preventDefault()
    const element = event.currentTarget
    const form = new FormData(element)
    await runAction(() => addAssetDocument(asset.id, {
      documentType: formValue(form, 'documentType'),
      title: formValue(form, 'title'),
      reference: optionalValue(form, 'reference') ?? null,
      notes: optionalValue(form, 'notes') ?? null,
    }), 'Document reference added to the asset file.')
    element.reset()
  }

  const toggleAssetStatus = (asset: FuneralAssetRecord) => {
    const nextStatus: FuneralAssetRecord['status'] = asset.status === 'ACTIVE' ? 'MAINTENANCE' : 'ACTIVE'
    void runAction(() => updateFuneralAsset(asset.id, { status: nextStatus }), `Asset status changed to ${titleCase(nextStatus)}.`)
  }

  const toggleInventoryStatus = (item: FuneralInventoryRecord) => {
    const nextStatus = item.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE'
    void runAction(() => updateFuneralInventoryItem(item.id, { status: nextStatus }), `Inventory item ${nextStatus === 'ACTIVE' ? 'activated' : 'deactivated'}.`)
  }

  const dashboard = [
    { label: 'Registered assets', value: catalog.assets.length },
    { label: 'Awaiting clearance', value: catalog.assets.filter((asset) => !asset.isCleared && asset.status === 'ACTIVE').length },
    { label: 'Vehicles available', value: catalog.assets.filter((asset) => asset.category === 'Vehicle' && asset.available).length },
    { label: 'Low stock items', value: catalog.inventory.filter((item) => item.quantityOnHand <= item.reorderLevel).length },
  ]

  return (
    <Section containerClassName="cases-page">
      <div className="cases resources">
        <header className="page-head">
          <p className="eyebrow">Fidelity management · stores and asset control</p>
          <h1>Assets &amp; inventory</h1>
          <p className="muted page-head__lead">Register acquisitions, clear assets for operational use, track custody and maintenance, reconcile receipts, and keep a complete issue and stock-movement ledger.</p>
        </header>
        <RiftsWorkflowLinks />
        {error && <p className="cases__error" role="alert">{error}</p>}
        {notice && <p className="cases__notice" role="status">{notice}</p>}

        <section className="resources__metrics" aria-label="Resource summary">
          {dashboard.map((metric) => (
            <article className="resources__metric card" key={metric.label}>
              <span>{metric.label}</span>
              <strong>{metric.value}</strong>
            </article>
          ))}
        </section>

        <nav className="resources__tabs" aria-label="Asset and inventory workflows">
          {tabs.map((item) => (
            <button className={`resources__tab${tab === item.id ? ' is-active' : ''}`} key={item.id} type="button" onClick={() => setTab(item.id)}>
              {item.label}
            </button>
          ))}
        </nav>
        {(tab === 'assets' || tab === 'inventory') && (
          <label className="field resources__search">
            <span className="field__label">Search register</span>
            <input className="input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Code, name, category or location" />
          </label>
        )}

        {tab === 'assets' && (
          <>
            <section className="card cases__card">
              <div className="cases__heading"><div><p className="eyebrow">Acquisition and registration</p><h2>Register an asset</h2></div></div>
              <form className="cases__resource-form resources__form" onSubmit={(event) => void saveAsset(event)}>
                <label className="field"><span className="field__label">Asset code</span><input className="input" name="assetCode" required maxLength={100} /></label>
                <label className="field"><span className="field__label">Asset name</span><input className="input" name="name" required maxLength={250} placeholder="e.g. Toyota Hiace" /></label>
                <label className="field"><span className="field__label">Asset category</span><select className="select" name="category"><option>Vehicle</option><option>Equipment</option><option>Furniture</option><option>Other</option></select></label>
                <label className="field"><span className="field__label">Department / branch</span><input className="input" name="department" maxLength={120} /></label>
                <label className="field"><span className="field__label">Acquisition date</span><input className="input" name="acquisitionDate" type="date" /></label>
                <label className="field"><span className="field__label">Unit cost</span><input className="input" name="unitCost" type="number" min="0" step="0.01" defaultValue="0" /></label>
                <label className="field"><span className="field__label">Acquisition cost</span><input className="input" name="acquisitionCost" type="number" min="0" step="0.01" defaultValue="0" /></label>
                <label className="field"><span className="field__label">Useful life (years)</span><input className="input" name="usefulLifeYears" type="number" min="0" max="100" defaultValue="0" /></label>
                <label className="field"><span className="field__label">Expected quantity</span><input className="input" name="quantityExpected" type="number" min="0" defaultValue="1" /></label>
                <label className="field"><span className="field__label">Delivered quantity</span><input className="input" name="quantityDelivered" type="number" min="0" defaultValue="0" /></label>
                <label className="field"><span className="field__label">Supplier</span><input className="input" name="supplierName" maxLength={250} /></label>
                <label className="field"><span className="field__label">Delivery note</span><input className="input" name="deliveryNoteNumber" maxLength={120} /></label>
                <label className="field"><span className="field__label">Invoice number</span><input className="input" name="invoiceNumber" maxLength={120} /></label>
                <label className="field"><span className="field__label">Procurement reference</span><input className="input" name="procurementReference" maxLength={120} /></label>
                <label className="field resources__wide"><span className="field__label">Description</span><textarea className="input" name="description" rows={2} maxLength={2000} /></label>
                <label className="field resources__wide"><span className="field__label">Serial numbers (one per line or comma-separated)</span><textarea className="input" name="serialNumbers" rows={2} /></label>
                <button className="btn btn--primary" type="submit" disabled={busy}>Register asset</button>
              </form>
            </section>

            <section className="resources__records">
              {filteredAssets.length === 0 && <p className="card cases__empty muted">No matching assets in the register.</p>}
              {filteredAssets.map((asset) => (
                <article className="card resources__record" key={asset.id}>
                  <div className="cases__heading">
                    <div><p className="eyebrow">{asset.assetCode} · {asset.category} · {asset.department || 'No department'}</p><h2>{asset.name}</h2></div>
                    <span className={`cases__status${asset.isCleared ? ' resources__status--ready' : ' resources__status--pending'}`}>{asset.isCleared ? 'Quality cleared' : titleCase(asset.inspectionStatus)}</span>
                  </div>
                  <div className="resources__details">
                    <span><b>Supplier</b>{asset.supplierName || '—'}</span>
                    <span><b>Acquired</b>{formatDate(asset.acquisitionDate)}</span>
                    <span><b>Acquisition cost</b>{formatAmount(asset.acquisitionCost)}</span>
                    <span><b>Delivered / expected</b>{asset.quantityDelivered} / {asset.quantityExpected ?? '—'}</span>
                    <span><b>Useful life</b>{asset.usefulLifeYears ? `${asset.usefulLifeYears} years` : '—'}</span>
                    <span><b>Serial units</b>{asset.serialNumbers.length}</span>
                    <span><b>Assignment</b>{asset.assignedCaseReference || (asset.available ? 'Available' : titleCase(asset.status))}</span>
                  </div>
                  {asset.acquisitionDate && asset.usefulLifeYears > 0 && (
                    <p className="muted">Annual straight-line depreciation estimate: {formatAmount(Number(asset.acquisitionCost) / asset.usefulLifeYears)}</p>
                  )}
                  {asset.serialNumbers.length > 0 && (
                    <details className="resources__details-panel"><summary>Serial / custody units</summary>
                      <div className="resources__table-wrap"><table className="resources__table"><thead><tr><th>Serial</th><th>Status</th><th>Custodian</th><th>Location</th></tr></thead>
                        <tbody>{asset.serialNumbers.map((unit) => <tr key={unit.id}><td>{unit.serialNumber}</td><td>{titleCase(unit.status)}</td><td>{unit.custodian || '—'}</td><td>{unit.location || '—'}</td></tr>)}</tbody></table></div>
                    </details>
                  )}
                  <details className="resources__details-panel">
                    <summary>Inspection and quality clearance</summary>
                    <form className="cases__resource-form resources__form" onSubmit={(event) => void saveInspection(event, asset)}>
                      <label className="field"><span className="field__label">Inspection status</span><select className="select" name="inspectionStatus" defaultValue={asset.inspectionStatus}><option value="PENDING_INSPECTION">Pending inspection</option><option value="TESTING_IN_PROGRESS">Testing in progress</option><option value="QUALITY_APPROVED">Quality approved</option><option value="REJECTED">Rejected</option></select></label>
                      <label className="field"><span className="field__label">Technician / inspector</span><input className="input" name="technicianName" defaultValue={asset.technicianName ?? ''} maxLength={120} /></label>
                      <label className="field"><span className="field__label">Inspection date</span><input className="input" name="inspectionDate" type="date" defaultValue={asset.inspectionDate?.slice(0, 10) ?? ''} /></label>
                      <label className="field resources__checkbox"><input type="checkbox" name="qualityTestPassed" defaultChecked={asset.qualityTestPassed} /><span>Quality test passed</span></label>
                      <label className="field"><span className="field__label">Approval document 1 reference</span><input className="input" name="approvalDocument1" defaultValue={asset.approvalDocument1 ?? ''} maxLength={250} /></label>
                      <label className="field"><span className="field__label">Approval document 2 reference</span><input className="input" name="approvalDocument2" defaultValue={asset.approvalDocument2 ?? ''} maxLength={250} /></label>
                      <label className="field"><span className="field__label">Approval document 3 reference</span><input className="input" name="approvalDocument3" defaultValue={asset.approvalDocument3 ?? ''} maxLength={250} /></label>
                      <label className="field resources__wide"><span className="field__label">Inspection notes</span><textarea className="input" name="inspectionNotes" rows={2} defaultValue={asset.inspectionNotes ?? ''} maxLength={2000} /></label>
                      <small className="muted resources__wide">Case vehicle selection is enabled only after quality approval, a passed test, and all three approval document references are recorded.</small>
                      <button className="btn btn--primary" type="submit" disabled={busy}>Save inspection</button>
                    </form>
                  </details>
                  <details className="resources__details-panel">
                    <summary>Maintenance and custody history</summary>
                    <div className="resources__history">
                      <div><h3>Maintenance</h3>{asset.maintenanceLogs.length ? asset.maintenanceLogs.map((entry) => <p key={entry.id}>{formatDate(entry.scheduledAt)} · {entry.description} · {titleCase(entry.status)}</p>) : <p className="muted">No maintenance records.</p>}</div>
                      <div><h3>Custody</h3>{asset.custodyHistory.length ? asset.custodyHistory.map((entry) => <p key={entry.id}>{entry.custodian} · {entry.location || '—'} · {formatDate(entry.issueDate)}{entry.returnDate ? ` to ${formatDate(entry.returnDate)}` : ' · current'}</p>) : <p className="muted">No custody records.</p>}</div>
                    </div>
                    <div className="resources__history-forms">
                      <form className="cases__resource-form resources__form" onSubmit={(event) => void saveMaintenance(event, asset)}>
                        <h3 className="resources__wide">Add maintenance entry</h3>
                        <label className="field resources__wide"><span className="field__label">Work / service description</span><input className="input" name="description" required maxLength={1000} /></label>
                        <label className="field"><span className="field__label">Scheduled date</span><input className="input" name="scheduledAt" type="date" defaultValue={today()} required /></label>
                        <label className="field"><span className="field__label">Status</span><select className="select" name="status"><option value="SCHEDULED">Scheduled</option><option value="IN_PROGRESS">In progress</option><option value="COMPLETED">Completed</option><option value="OVERDUE">Overdue</option></select></label>
                        <label className="field"><span className="field__label">Performed date</span><input className="input" name="performedAt" type="date" /></label>
                        <label className="field"><span className="field__label">Cost</span><input className="input" name="cost" type="number" min="0" step="0.01" defaultValue="0" /></label>
                        <label className="field"><span className="field__label">Service provider / technician</span><input className="input" name="performedBy" maxLength={120} /></label>
                        <button className="btn btn--outline" type="submit" disabled={busy}>Add maintenance</button>
                      </form>
                      <form className="cases__resource-form resources__form" onSubmit={(event) => void saveCustody(event, asset)}>
                        <h3 className="resources__wide">Record custody</h3>
                        <label className="field"><span className="field__label">Custodian</span><input className="input" name="custodian" required maxLength={120} /></label>
                        <label className="field"><span className="field__label">Location</span><input className="input" name="location" maxLength={250} /></label>
                        <label className="field"><span className="field__label">Issue date</span><input className="input" name="issueDate" type="date" defaultValue={today()} required /></label>
                        <label className="field"><span className="field__label">Return date</span><input className="input" name="returnDate" type="date" /></label>
                        <label className="field resources__wide"><span className="field__label">Notes</span><input className="input" name="notes" maxLength={1000} /></label>
                        <button className="btn btn--outline" type="submit" disabled={busy}>Add custody record</button>
                      </form>
                    </div>
                  </details>
                  <details className="resources__details-panel">
                    <summary>Asset documents</summary>
                    <div className="resources__history">
                      {asset.documents.length ? asset.documents.map((document) => (
                        <p key={document.id}><strong>{document.title}</strong> · {titleCase(document.documentType)} · {document.reference || 'No reference'}{document.notes ? ` · ${document.notes}` : ''}</p>
                      )) : <p className="muted">No asset documents recorded.</p>}
                    </div>
                    <form className="cases__resource-form resources__form" onSubmit={(event) => void saveAssetDocument(event, asset)}>
                      <label className="field"><span className="field__label">Document type</span><input className="input" name="documentType" required maxLength={80} placeholder="e.g. invoice, registration, insurance" /></label>
                      <label className="field"><span className="field__label">Document title</span><input className="input" name="title" required maxLength={250} /></label>
                      <label className="field"><span className="field__label">Document reference / link</span><input className="input" name="reference" maxLength={250} /></label>
                      <label className="field"><span className="field__label">Notes</span><input className="input" name="notes" maxLength={1000} /></label>
                      <small className="muted resources__wide">Record a managed document reference; files are not uploaded or stored by this register.</small>
                      <button className="btn btn--outline" type="submit" disabled={busy}>Add document reference</button>
                    </form>
                  </details>
                  {asset.category === 'Vehicle' && (
                    <button className="btn btn--outline resources__status-button" type="button" disabled={busy || (!asset.available && asset.status === 'ACTIVE')} onClick={() => toggleAssetStatus(asset)}>
                      {asset.status === 'ACTIVE' ? 'Mark for maintenance' : 'Return to service'}
                    </button>
                  )}
                </article>
              ))}
            </section>
          </>
        )}

        {tab === 'inventory' && (
          <>
            <section className="card cases__card">
              <div className="cases__heading"><div><p className="eyebrow">Stores register</p><h2>Add stock item</h2></div></div>
              <form className="cases__resource-form resources__form" onSubmit={(event) => void saveInventory(event)}>
                <label className="field"><span className="field__label">Item code</span><input className="input" name="itemCode" required maxLength={100} /></label>
                <label className="field"><span className="field__label">Item name</span><input className="input" name="name" required maxLength={250} placeholder="e.g. Standard coffin" /></label>
                <label className="field"><span className="field__label">Category</span><select className="select" name="category"><option value="COFFIN">Coffin</option><option value="OTHER">Other</option></select></label>
                <label className="field"><span className="field__label">Unit</span><input className="input" name="unit" defaultValue="each" required maxLength={30} /></label>
                <label className="field"><span className="field__label">Opening balance</span><input className="input" name="quantityOnHand" type="number" min="0" max="1000000" defaultValue="0" required /></label>
                <label className="field"><span className="field__label">Reorder level</span><input className="input" name="reorderLevel" type="number" min="0" max="1000000" defaultValue="0" required /></label>
                <label className="field"><span className="field__label">Unit cost</span><input className="input" name="unitCost" type="number" min="0" step="0.01" defaultValue="0" /></label>
                <label className="field"><span className="field__label">Supplier</span><input className="input" name="supplierName" maxLength={250} /></label>
                <label className="field"><span className="field__label">Bin / store location</span><input className="input" name="locationBin" maxLength={120} /></label>
                <label className="field resources__wide"><span className="field__label">Description</span><textarea className="input" name="description" rows={2} maxLength={2000} /></label>
                <button className="btn btn--primary" type="submit" disabled={busy}>Add stock item</button>
              </form>
            </section>
            <section className="resources__records">
              {filteredInventory.length === 0 && <p className="card cases__empty muted">No matching inventory items.</p>}
              {filteredInventory.map((item) => (
                <article className="card resources__record" key={item.id}>
                  <div className="cases__heading"><div><p className="eyebrow">{item.itemCode} · {item.category} · {item.locationBin || 'No bin assigned'}</p><h2>{item.name}</h2></div><span className="cases__status">{titleCase(item.status)}</span></div>
                  {item.description && <p>{item.description}</p>}
                  <div className="resources__details">
                    <span><b>On hand</b>{item.quantityOnHand} {item.unit}</span>
                    <span><b>Reserved for active cases</b>{item.reservedQuantity}</span>
                    <span><b>Reorder point</b>{item.reorderLevel}</span>
                    <span><b>Supplier</b>{item.supplierName || '—'}</span>
                    <span><b>Unit cost</b>{formatAmount(item.unitCost)}</span>
                    <span><b>Stock status</b>{item.quantityOnHand <= item.reorderLevel ? 'Reorder required' : 'Sufficient'}</span>
                  </div>
                  <form className="cases__resource-form resources__adjust-form" onSubmit={(event) => void saveAdjustment(event, item)}>
                    <label className="field"><span className="field__label">Adjustment date</span><input className="input" name="occurredAt" type="date" defaultValue={today()} required /></label>
                    <label className="field"><span className="field__label">Direction</span><select className="select" name="direction"><option value="INCREASE">Increase</option><option value="DECREASE">Decrease</option></select></label>
                    <label className="field"><span className="field__label">Quantity</span><input className="input" name="quantity" type="number" min="1" max="1000000" required /></label>
                    <label className="field"><span className="field__label">Reason</span><input className="input" name="reason" required maxLength={500} placeholder="e.g. stock count correction" /></label>
                    <button className="btn btn--outline" type="submit" disabled={busy}>Post adjustment</button>
                    <button className="btn btn--outline" type="button" disabled={busy} onClick={() => toggleInventoryStatus(item)}>{item.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}</button>
                  </form>
                </article>
              ))}
            </section>
          </>
        )}

        {tab === 'receiving' && (
          <>
            <section className="card cases__card">
              <div className="cases__heading"><div><p className="eyebrow">Inward goods ledger</p><h2>Record goods received</h2></div></div>
              <form className="cases__resource-form resources__form" onSubmit={(event) => void saveGoodsReceived(event)}>
                <label className="field resources__wide"><span className="field__label">Inventory item / asset</span><select className="select" name="resource" required defaultValue=""><option value="" disabled>Select item to receive</option><optgroup label="Stores inventory">{catalog.inventory.map((item) => <option value={`item:${item.id}`} key={item.id}>{item.itemCode} · {item.name}</option>)}</optgroup><optgroup label="Assets">{catalog.assets.map((asset) => <option value={`asset:${asset.id}`} key={asset.id}>{asset.assetCode} · {asset.name}</option>)}</optgroup></select></label>
                <label className="field"><span className="field__label">Date received</span><input className="input" name="receivedAt" type="date" defaultValue={today()} required /></label>
                <label className="field"><span className="field__label">Goods received</span><input className="input" name="goodsReceived" required maxLength={250} /></label>
                <label className="field"><span className="field__label">Supplier</span><input className="input" name="supplier" required maxLength={250} /></label>
                <label className="field"><span className="field__label">Quantity received</span><input className="input" name="quantity" type="number" min="1" required /></label>
                <label className="field"><span className="field__label">Purchase order expected quantity</span><input className="input" name="quantityExpected" type="number" min="1" /></label>
                <label className="field"><span className="field__label">Purchase order</span><input className="input" name="purchaseOrder" required maxLength={120} /></label>
                <label className="field"><span className="field__label">Bin location</span><input className="input" name="binLocation" maxLength={120} /></label>
                <label className="field"><span className="field__label">Received by</span><input className="input" name="receiver" required maxLength={120} /></label>
                <label className="field"><span className="field__label">Checked by</span><input className="input" name="checker" required maxLength={120} /></label>
                <label className="field"><span className="field__label">Delivery note / cross-reference</span><input className="input" name="crossReference" maxLength={120} /></label>
                <label className="field resources__wide"><span className="field__label">Serial numbers for asset units, if applicable</span><textarea className="input" name="serialNumbers" rows={2} /></label>
                <label className="field resources__wide"><span className="field__label">Remarks</span><textarea className="input" name="remarks" rows={2} maxLength={2000} /></label>
                <small className="muted resources__wide">A receipt increases the selected stock balance and writes to the goods-received and stock movement registers. Partial deliveries retain the outstanding purchase quantity.</small>
                <button className="btn btn--primary" type="submit" disabled={busy}>Post receipt</button>
              </form>
            </section>
            <section className="card resources__table-card">
              <h2>Goods received register</h2>
              <div className="resources__table-wrap"><table className="resources__table">
                <thead><tr><th>Entry / date</th><th>Goods</th><th>Supplier / PO</th><th>Received</th><th>Outstanding</th><th>Received / checked by</th></tr></thead>
                <tbody>{catalog.goodsReceived.map((entry) => <tr key={entry.id}><td>{entry.entryNumber}<small>{formatDate(entry.receivedAt)}</small></td><td>{entry.goodsReceived}<small>{entry.asset?.assetCode ?? entry.inventoryItem?.itemCode ?? ''}</small></td><td>{entry.supplier}<small>{entry.purchaseOrder}</small></td><td>{entry.quantity}{entry.quantityExpected ? ` / ${entry.quantityExpected}` : ''}</td><td>{entry.outstanding}</td><td>{entry.receiver}<small>{entry.checker}</small></td></tr>)}
                  {catalog.goodsReceived.length === 0 && <tr><td colSpan={6}>No receipts recorded.</td></tr>}</tbody>
              </table></div>
            </section>
          </>
        )}

        {tab === 'issues' && (
          <>
            <section className="card cases__card">
              <div className="cases__heading"><div><p className="eyebrow">Stores outward ledger</p><h2>Issue inventory</h2></div></div>
              <form className="cases__resource-form resources__form" onSubmit={(event) => void saveIssue(event)}>
                <label className="field"><span className="field__label">Inventory item</span><select className="select" name="inventoryItemId" required defaultValue=""><option value="" disabled>Select item</option>{catalog.inventory.map((item) => <option value={item.id} key={item.id} disabled={item.status !== 'ACTIVE' || item.quantityOnHand === 0}>{item.itemCode} · {item.name} ({item.quantityOnHand} {item.unit})</option>)}</select></label>
                <label className="field"><span className="field__label">Issue date</span><input className="input" name="issuedAt" type="date" defaultValue={today()} required /></label>
                <label className="field"><span className="field__label">Urgency</span><select className="select" name="urgency"><option value="NORMAL">Normal</option><option value="LOW">Low</option><option value="HIGH">High</option><option value="URGENT">Urgent</option></select></label>
                <label className="field"><span className="field__label">Target date</span><input className="input" name="targetDate" type="date" /></label>
                <label className="field"><span className="field__label">Quantity</span><input className="input" name="quantity" type="number" min="1" required /></label>
                <label className="field"><span className="field__label">Requesting location</span><input className="input" name="requestingLocation" required maxLength={250} /></label>
                <label className="field"><span className="field__label">Location reference</span><input className="input" name="locationReference" maxLength={120} /></label>
                <label className="field"><span className="field__label">Issued by</span><input className="input" name="issuer" required maxLength={120} /></label>
                <label className="field resources__wide"><span className="field__label">Received by / acknowledgement</span><input className="input" name="receiverDetails" required maxLength={250} /></label>
                <label className="field resources__wide"><span className="field__label">Remarks</span><textarea className="input" name="remarks" rows={2} maxLength={2000} /></label>
                <button className="btn btn--primary" type="submit" disabled={busy}>Post issue</button>
              </form>
            </section>
            <section className="card resources__table-card">
              <h2>Issues register</h2>
              <div className="resources__table-wrap"><table className="resources__table">
                <thead><tr><th>Entry / date</th><th>Item</th><th>Urgency</th><th>Quantity</th><th>Destination</th><th>Issued / received by</th></tr></thead>
                <tbody>{catalog.issues.map((entry) => <tr key={entry.id}><td>{entry.entryNumber}<small>{formatDate(entry.issuedAt)}</small></td><td>{entry.itemDescription}<small>{entry.inventoryItem?.itemCode ?? ''}</small></td><td>{titleCase(entry.urgency)}</td><td>{entry.quantity}</td><td>{entry.requestingLocation}<small>{entry.locationReference || ''}</small></td><td>{entry.issuer}<small>{entry.receiverDetails}</small></td></tr>)}
                  {catalog.issues.length === 0 && <tr><td colSpan={6}>No issues recorded.</td></tr>}</tbody>
              </table></div>
            </section>
          </>
        )}

        {tab === 'ledger' && (
          <section className="card resources__table-card">
            <div className="cases__heading"><div><p className="eyebrow">Inventory control</p><h2>Stock cards and movement history</h2></div></div>
            <div className="resources__table-wrap"><table className="resources__table">
              <thead><tr><th>Date</th><th>Item</th><th>Movement</th><th>Quantity</th><th>Reference / destination</th><th>Notes</th></tr></thead>
              <tbody>{catalog.movements.map((movement) => <tr key={movement.id}><td>{formatDate(movement.occurredAt)}</td><td>{movement.inventoryItem.itemCode}<small>{movement.inventoryItem.name}</small></td><td>{titleCase(movement.movementType)}</td><td>{movement.quantity}</td><td>{movement.reference || '—'}<small>{movement.fromTo || movement.funeralCase?.reference || ''}</small></td><td>{movement.remarks || '—'}</td></tr>)}
                {catalog.movements.length === 0 && <tr><td colSpan={6}>No stock movements recorded.</td></tr>}</tbody>
            </table></div>
          </section>
        )}
      </div>
    </Section>
  )
}

export default AssetInventoryPage
