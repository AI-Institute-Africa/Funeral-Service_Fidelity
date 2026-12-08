import { useEffect, useState, type FormEvent } from 'react'
import { Section } from '@/components/ui/Section'
import { getMyFuneralTasks, updateMyFuneralTask, type CaseTaskRecord, type CaseTaskStatus } from './cases-api'
import './cases.css'

function statusLabel(status: CaseTaskStatus): string {
  return status.replaceAll('_', ' ').toLowerCase()
}

function updateStatus(value: string): Exclude<CaseTaskStatus, 'ASSIGNED'> | null {
  if (value === 'IN_PROGRESS' || value === 'COMPLETED' || value === 'BLOCKED') return value
  return null
}

function MyTasksPage() {
  const [tasks, setTasks] = useState<CaseTaskRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const load = () => {
      void getMyFuneralTasks()
        .then((rows) => {
          setTasks(rows)
          setError('')
        })
        .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Your tasks could not be loaded.'))
        .finally(() => setLoading(false))
    }
    load()
    const timer = window.setInterval(load, 15_000)
    window.addEventListener('focus', load)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', load)
    }
  }, [])

  const updateTask = async (event: FormEvent<HTMLFormElement>, task: CaseTaskRecord) => {
    event.preventDefault()
    const formElement = event.currentTarget
    const values = new FormData(formElement)
    const status = updateStatus(String(values.get('status') ?? ''))
    const note = String(values.get('note') ?? '').trim()
    if (!status) {
      setError('Choose a task status before saving.')
      return
    }
    if (status === 'BLOCKED' && !note) {
      setError('Add a short reason when blocking a task.')
      return
    }
    setBusyId(task.id)
    setError('')
    setNotice('')
    try {
      const result = await updateMyFuneralTask(task.id, { status, ...(note ? { note } : {}) })
      const notification = result.notification.group
      setNotice(notification.status === 'failed'
        ? `${result.task.code} saved as ${statusLabel(result.task.status)}. The family group could not be notified: ${notification.detail}`
        : `${result.task.code} saved as ${statusLabel(result.task.status)}${notification.status === 'sent' ? ' and the case group was notified' : ''}.`)
      setTasks(await getMyFuneralTasks())
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The task update could not be saved.')
    } finally {
      setBusyId('')
    }
  }

  const openCount = tasks.filter((task) => task.status !== 'COMPLETED').length
  const blockedCount = tasks.filter((task) => task.status === 'BLOCKED').length

  return (
    <Section containerClassName="cases-page">
      <div className="cases">
        <header className="page-head">
          <p className="eyebrow">Fidelity staff · funeral operations</p>
          <h1>My tasks</h1>
          <p className="muted page-head__lead">View your assigned case work and update progress here or by replying to your WhatsApp task message.</p>
        </header>
        <div className="tasks__metrics" aria-label="Task summary">
          <div className="card"><span>Assigned</span><strong>{tasks.length}</strong></div>
          <div className="card"><span>Still open</span><strong>{openCount}</strong></div>
          <div className="card"><span>Needs help</span><strong>{blockedCount}</strong></div>
        </div>
        {error && <p className="cases__error" role="alert">{error}</p>}
        {notice && <p className="cases__notice" role="status">{notice}</p>}
        {loading && <p role="status">Loading your tasks…</p>}
        {!loading && tasks.length === 0 && <div className="card cases__empty"><h2>No tasks assigned</h2><p>New funeral case assignments will appear here and be sent to your WhatsApp number when it is on your staff profile.</p></div>}
        <div className="cases__list">
          {tasks.map((task) => (
            <article className="card cases__card" key={task.id}>
              <div className="cases__heading">
                <div><p className="eyebrow">{task.caseReference} · {task.code}</p><h2>{task.title}</h2></div>
                <span className={`cases__task-status cases__task-status--${task.status.toLowerCase()}`}>{statusLabel(task.status)}</span>
              </div>
              {task.description && <p>{task.description}</p>}
              <p className="muted">
                {task.priority.toLowerCase()} priority
                {task.dueAt ? ` · Due ${new Date(task.dueAt).toLocaleString('en-GB')}` : ' · No due date set'}
              </p>
              {task.status === 'COMPLETED'
                ? <p className="tasks__completed">Completed {task.completedAt ? new Date(task.completedAt).toLocaleString('en-GB') : ''}</p>
                : <form className="tasks__update-form" onSubmit={(event) => void updateTask(event, task)}>
                  <label className="field"><span className="field__label">Update status</span>
                    <select className="select" name="status" required defaultValue={task.status === 'ASSIGNED' ? '' : task.status}>
                      <option value="" disabled>Choose progress</option>
                      <option value="IN_PROGRESS">In progress</option>
                      <option value="COMPLETED">Completed</option>
                      <option value="BLOCKED">Blocked — needs help</option>
                    </select>
                  </label>
                  <label className="field"><span className="field__label">Progress note <small>(required if blocked)</small></span>
                    <textarea className="input" name="note" rows={2} maxLength={500} placeholder="Optional update for your team." />
                  </label>
                  <button className="btn btn--primary" type="submit" disabled={busyId === task.id}>
                    {busyId === task.id ? 'Saving…' : 'Save update'}
                  </button>
                </form>}
              <p className="tasks__whatsapp-hint">WhatsApp: reply <strong>START {task.code}</strong>, <strong>DONE {task.code}</strong>, or <strong>BLOCKED {task.code} followed by a reason</strong>. If this is your only open task, you can reply <strong>DONE</strong> without the code.</p>
              {task.updates.length > 0 && <details className="cases__task-history">
                <summary>Progress history ({task.updates.length})</summary>
                <ul>{task.updates.map((update) => (
                  <li key={update.id}>
                    <strong>{update.author}</strong> · {statusLabel(update.status)} · {new Date(update.createdAt).toLocaleString('en-GB')}
                    {update.note && <span> — {update.note}</span>}
                    <small>{update.source.toLowerCase()}</small>
                  </li>
                ))}</ul>
              </details>}
            </article>
          ))}
        </div>
      </div>
    </Section>
  )
}

export default MyTasksPage
