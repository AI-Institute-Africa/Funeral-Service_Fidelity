const baseUrl = (import.meta.env.VITE_RIFTS_BASE_URL || 'https://nbsz.pythonanywhere.com').replace(/\/+$/, '')

const workflows = [
  { label: 'Asset & vehicle register', path: '/assets/' },
  { label: 'Goods received', path: '/assets/goods-received/' },
  { label: 'Stores issues register', path: '/assets/issues-register/' },
  { label: 'Form 27 receipts', path: '/assets/form27/' },
  { label: 'Form 216 entries', path: '/assets/form216/' },
  { label: 'Board of survey', path: '/assets/board-of-survey/' },
]

export default function RiftsWorkflowLinks() {
  return (
    <section className="card stack" aria-labelledby="rifts-workflows-title">
      <div>
        <p className="eyebrow">Separate system</p>
        <h2 id="rifts-workflows-title">Continue in ZRP Rifts</h2>
        <p className="muted">These links open Rifts in a new tab. Records and sign-in remain separate; no data is synchronized.</p>
      </div>
      <nav aria-label="ZRP Rifts asset and inventory workflows">
        {workflows.map(({ label, path }) => (
          <a
            className="btn btn--outline"
            href={`${baseUrl}${path}`}
            key={path}
            rel="noopener noreferrer"
            target="_blank"
          >
            {label}
          </a>
        ))}
      </nav>
    </section>
  )
}
