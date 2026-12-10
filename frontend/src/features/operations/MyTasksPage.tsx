import { useEffect, useMemo, useState } from 'react'
import { Section } from '@/components/ui/Section'
import { getMyFuneralTasks, updateMyFuneralTask, type CaseTaskRecord, type CaseTaskStatus } from './cases-api'
import { matchesTaskFilter, matchesTaskSearch, taskActions, taskFilters, type TaskAction, type TaskFilter } from './task-filters'
import '../admin/portal.css'
import './cases.css'

function statusLabel(status: CaseTaskStatus): string {
  return status.replaceAll('_', ' ').toLowerCase()
}

function MyTasksPage() {
  const [tasks, setTasks] = useState<CaseTaskRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [filter, setFilter] = useState<TaskFilter>('open')
  const [search, setSearch] = useState('')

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

  const updateTask = async (task: CaseTaskRecord, status: TaskAction['status'], form: HTMLFormElement | null) => {
    const note = String((form ? new FormData(form) : null)?.get('note') ?? '').trim()
    if (status === 'BLOCKED' && !note) {
      setError(`Add a short reason in the note for ${task.code} before asking for help.`)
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
      form?.reset()
      setTasks(await getMyFuneralTasks())
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The task update could not be saved.')
    } finally {
      setBusyId('')
    }
  }

  const openCount = tasks.filter((task) => task.status !== 'COMPLETED').length
  const blockedCount = tasks.filter((task) => task.status === 'BLOCKED').length
  const visible = useMemo(
    () => tasks.filter((task) => matchesTaskFilter(task, filter) && matchesTaskSearch(task, search)),
    [tasks, filter, search],
  )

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
        {tasks.length > 0 && <div className="portal-toolbar">
          <div className="portal-toolbar__chips" role="group" aria-label="Filter tasks">
            {taskFilters.map((chip) => (
              <button key={chip.id} type="button" className="chip" aria-pressed={filter === chip.id} onClick={() => setFilter(chip.id)}>
                {chip.label} ({tasks.filter((task) => matchesTaskFilter(task, chip.id)).length})
              </button>
            ))}
          </div>
          <label className="portal-search">
            <span className="visually-hidden">Search tasks</span>
            <input type="search" className="input" placeholder="Search by task, case or title" value={search} onChange={(event) => setSearch(event.target.value)} />
          </label>
        </div>}
        {tasks.length > 0 && visible.length === 0 && <p className="muted" role="status">No tasks match this filter{search.trim() ? ' and search' : ''}.</p>}
        <div className="cases__list">
          {visible.map((task) => (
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
                : <form className="tasks__update-form" onSubmit={(event) => event.preventDefault()}>
                  <label className="field"><span className="field__label">Progress note <small>(required for “Needs help”)</small></span>
                    <textarea className="input" name="note" rows={2} maxLength={500} placeholder="Optional update for your team." />
                  </label>
                  <div className="tasks__actions" role="group" aria-label={`Update ${task.code}`}>
                    {taskActions(task.status).map((action) => (
                      <button
                        key={action.status}
                        type="button"
                        className={`btn btn--sm ${action.primary ? 'btn--primary' : 'btn--outline'}`}
                        disabled={busyId !== ''}
                        onClick={(event) => void updateTask(task, action.status, event.currentTarget.form)}
                      >
                        {action.label}
                      </button>
                    ))}
                    {busyId === task.id && <span className="muted" role="status">Saving…</span>}
                  </div>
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
