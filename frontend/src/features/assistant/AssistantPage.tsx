import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Icon, type IconName } from '@/components/ui/Icon'
import { Section } from '@/components/ui/Section'
import { respond, suggestions as initialSuggestions, type Link as ReplyLink, type ReplyKind } from './engine'
import './assistant.css'

const EMERGENCY_PHONE = '+263 771 417 719'
const EMERGENCY_HREF = 'tel:+263771417719'

const OPENING_TEXT =
  'Hello, and welcome. I am Fidelity Life’s demonstration support assistant. I can help with practical first steps, funeral plans and claims, remembrance ideas, journaling prompts, and finding someone to talk to. I am not a person or a counsellor. What would you like help with today?'

type Message = {
  id: number
  from: 'bot' | 'user'
  text: string
  time: string
  kind?: ReplyKind
  links?: ReplyLink[]
  sources?: Array<{ title: string; category: string }>
  modelUsed?: string
}

type Starter = {
  label: string
  question: string
  blurb: string
  icon: IconName
}

const starters: Starter[] = [
  {
    label: 'First 48 hours',
    question: 'What should we do in the next 48 hours?',
    blurb: 'A gentle checklist for the first days',
    icon: 'file',
  },
  {
    label: 'Remembrance',
    question: 'Remembrance ideas for my father',
    blurb: 'Ways to keep their memory close',
    icon: 'flower',
  },
  {
    label: 'Journaling',
    question: 'Give me a journaling prompt',
    blurb: 'Short prompts to help you write',
    icon: 'sparkle',
  },
  {
    label: 'Find support',
    question: 'Where can I find counselling?',
    blurb: 'Talk to a person who can help',
    icon: 'heart',
  },
]

const now = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })

const opening = (): Message[] => [{ id: 0, from: 'bot', text: OPENING_TEXT, time: now() }]

/** Clipboard access needs a secure context; keep a manual fallback for plain-http demos. */
async function copyText(text: string) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text)
      return
    } catch {
      // Permission denied or an insecure frame: try the older path below.
    }
  }

  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.top = '-1000px'
  area.style.opacity = '0'
  document.body.appendChild(area)
  area.select()
  const copied = document.execCommand('copy')
  document.body.removeChild(area)
  if (!copied) throw new Error('Copy failed')
}

function modelLabel(modelUsed: string) {
  switch (modelUsed) {
    case 'offline-fallback':
      return 'Scripted answer'
    case 'fidelity-rag-native':
      return 'Fidelity knowledge base'
    case 'fidelity-rag-llm':
      return 'Knowledge base + AI'
    case 'safety-rule':
      return 'Safety response'
    default:
      return modelUsed
  }
}

/** Bold runs in model answers, e.g. "**Mandatory permits**" — rendered as text, never as HTML. */
function withBold(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
    part.startsWith('**') && part.endsWith('**') ? (
      <strong key={index}>{part.slice(2, -2)}</strong>
    ) : (
      <span key={index}>{part}</span>
    ),
  )
}

/** A small, safe subset of Markdown: blank lines, bullets and numbered steps. */
function RichText({ text }: { text: string }) {
  return (
    <div className="as-bubble__text">
      {text.split('\n').map((line, index) => {
        const trimmed = line.trim()
        if (!trimmed) return <span key={index} className="as-line as-line--blank" aria-hidden="true" />

        const bullet = /^[•-]\s+/.test(trimmed)
        const numbered = /^(\d+)[.)]\s+/.exec(trimmed)

        if (bullet) {
          return (
            <span key={index} className="as-line as-line--bullet">
              <span className="as-line__marker" aria-hidden="true">•</span>
              <span>{withBold(trimmed.replace(/^[•-]\s+/, ''))}</span>
            </span>
          )
        }

        if (numbered) {
          return (
            <span key={index} className="as-line as-line--bullet">
              <span className="as-line__marker" aria-hidden="true">{numbered[1]}.</span>
              <span>{withBold(trimmed.replace(/^\d+[.)]\s+/, ''))}</span>
            </span>
          )
        }

        return (
          <span key={index} className="as-line">
            {withBold(trimmed)}
          </span>
        )
      })}
    </div>
  )
}

function MessageBubble({ message }: { message: Message }) {
  const isBot = message.from === 'bot'
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle')
  const copyTimer = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current)
    },
    [],
  )

  async function copy() {
    try {
      await copyText(message.text)
      setCopyState('copied')
    } catch {
      setCopyState('error')
    }
    if (copyTimer.current) window.clearTimeout(copyTimer.current)
    copyTimer.current = window.setTimeout(() => setCopyState('idle'), 2400)
  }

  const copyLabel =
    copyState === 'copied'
      ? 'Answer copied to clipboard'
      : copyState === 'error'
        ? 'Could not copy the answer'
        : 'Copy answer'
  const copyTextLabel = copyState === 'copied' ? 'Copied' : copyState === 'error' ? 'Try again' : 'Copy'

  return (
    <article className={`as-msg as-msg--${message.from}${message.kind === 'crisis' ? ' as-msg--crisis' : ''}`}>
      {isBot && (
        <span className="as-msg__avatar" aria-hidden="true">
          <Icon name="sparkle" size={14} />
        </span>
      )}
      <div className="as-msg__body">
        <div className="as-bubble">
          <RichText text={message.text} />

          {message.sources && message.sources.length > 0 && (
            <div className="as-sources">
              <span className="as-sources__label">Knowledge sources</span>
              {message.sources.map((source, index) => (
                <span key={`${source.title}-${index}`} className="as-source" title={source.category}>
                  <Icon name="file" size={11} />
                  {source.title}
                </span>
              ))}
            </div>
          )}

          {message.links && message.links.length > 0 && (
            <div className="as-links">
              {message.links.map((link) => (
                <Link key={link.to} className="btn btn--outline btn--sm" to={link.to}>
                  {link.label}
                  <Icon name="arrow-right" size={14} />
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="as-msg__meta">
          <span className="as-msg__author">{isBot ? 'Fidelity Support Assistant' : 'You'}</span>
          <time>{message.time}</time>
          {isBot && message.modelUsed && (
            <span className="as-model">
              <Icon name={message.kind === 'crisis' ? 'shield' : 'file'} size={12} />
              {modelLabel(message.modelUsed)}
            </span>
          )}
          {isBot && message.text.trim() !== '' && (
            <button
              type="button"
              className={`as-copy${copyState === 'copied' ? ' is-copied' : ''}${copyState === 'error' ? ' is-error' : ''}`}
              onClick={() => void copy()}
              aria-label={copyLabel}
              title={copyLabel}
            >
              <Icon name={copyState === 'copied' ? 'check' : copyState === 'error' ? 'alert' : 'copy'} size={12} />
              <span>{copyTextLabel}</span>
            </button>
          )}
        </div>
      </div>
    </article>
  )
}

export default function AssistantPage() {
  const [messages, setMessages] = useState<Message[]>(opening)
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(false)
  const [suggested, setSuggested] = useState<string[]>(initialSuggestions)
  const logRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const nextId = useRef(1)
  const hasInteracted = useRef(false)

  useEffect(() => {
    if (!hasInteracted.current) return
    const log = logRef.current
    if (!log) return
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    log.scrollTo({ top: log.scrollHeight, behavior: reduceMotion ? 'auto' : 'smooth' })
  }, [messages, loading])

  async function ask(text: string) {
    const question = text.trim()
    if (!question || loading) return

    hasInteracted.current = true
    const userMsgId = nextId.current++
    setMessages((current) => [...current, { id: userMsgId, from: 'user', text: question, time: now() }])
    setDraft('')
    setLoading(true)

    try {
      const response = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: question,
          history: messages.map((message) => ({
            role: message.from === 'user' ? 'user' : 'assistant',
            content: message.text,
          })),
        }),
      })

      if (!response.ok) throw new Error('Server returned an error')

      const data = await response.json()
      const botMsgId = nextId.current++
      setMessages((current) => [
        ...current,
        {
          id: botMsgId,
          from: 'bot',
          text: data.answer,
          time: now(),
          sources: data.sources,
          modelUsed: data.modelUsed,
        },
      ])
      if (data.suggestedQuestions && data.suggestedQuestions.length > 0) {
        setSuggested(data.suggestedQuestions)
      }
    } catch {
      // The scripted engine keeps the demo useful when the API is not running.
      const fallback = respond(question)
      const botMsgId = nextId.current++
      setMessages((current) => [
        ...current,
        {
          id: botMsgId,
          from: 'bot',
          text: fallback.text,
          time: now(),
          kind: fallback.kind,
          links: fallback.links,
          modelUsed: 'offline-fallback',
        },
      ])
      setSuggested(initialSuggestions)
    } finally {
      setLoading(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    ask(draft)
  }

  function reset() {
    setMessages(opening())
    setSuggested(initialSuggestions)
    setDraft('')
    nextId.current = 1
    hasInteracted.current = false
    if (logRef.current) logRef.current.scrollTop = 0
    inputRef.current?.focus()
  }

  return (
    <Section containerClassName="as-page">
      <div className="as-intro">
        <p className="eyebrow">Grief &amp; funeral support</p>
        <h1>Support, one question at a time.</h1>
        <p className="as-lede">
          Ask about the first 48 hours, funeral plans and claims, remembrance ideas, or finding someone to talk to.
          This is a demonstration assistant, not a person or a counsellor.
        </p>

        <div className="as-help">
          <p className="as-help__label">Prefer to speak to someone?</p>
          <a className="as-help__call" href={EMERGENCY_HREF}>
            <span className="as-help__icon" aria-hidden="true">
              <Icon name="phone" size={16} />
            </span>
            <span>
              <strong>Call our 24/7 team</strong>
              <small>{EMERGENCY_PHONE}</small>
            </span>
          </a>
          <p className="as-help__note">If someone is in immediate danger, contact local emergency services.</p>
        </div>
      </div>

      <div className="as-chat" aria-label="Fidelity support assistant chat">
        <header className="as-top">
          <div className="as-identity">
            <span className="as-avatar" aria-hidden="true">
              <Icon name="sparkle" size={22} />
            </span>
            <div className="as-identity__text">
              <p className="as-name">Fidelity Support Assistant</p>
              <p className="as-status">
                <span className="as-status__dot" aria-hidden="true" />
                Ready to help <span className="as-status__detail">· Demonstration</span>
              </p>
            </div>
          </div>
          <a className="as-call" href={EMERGENCY_HREF}>
            <Icon name="phone" size={15} />
            <span className="as-call__label">Call 24/7</span>
          </a>
        </header>

        <div className="as-trust" aria-label="About this chat">
          <span><Icon name="shield" size={13} /> Safety-first answers</span>
          <span><Icon name="lock" size={13} /> No personal details needed</span>
          <span><Icon name="phone" size={13} /> Human help 24/7</span>
        </div>

        <div
          ref={logRef}
          className="as-log"
          role="log"
          aria-live="polite"
          aria-relevant="additions"
          aria-busy={loading}
          aria-label="Conversation"
        >
          <div className="as-day"><span>Today</span></div>

          {messages.map((message) => (
            <MessageBubble key={message.id} message={message} />
          ))}

          {messages.length === 1 && (
            <section className="as-start" aria-labelledby="as-start-heading">
              <h2 id="as-start-heading">Where would you like to start?</h2>
              <div className="as-start-grid">
                {starters.map((starter) => (
                  <button
                    key={starter.label}
                    type="button"
                    className="as-start-card"
                    onClick={() => ask(starter.question)}
                    disabled={loading}
                  >
                    <span className="as-start-card__icon" aria-hidden="true">
                      <Icon name={starter.icon} size={18} />
                    </span>
                    <span className="as-start-card__label">{starter.label}</span>
                    <span className="as-start-card__blurb">{starter.blurb}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {loading && (
            <div className="as-typing" role="status">
              <span className="as-msg__avatar" aria-hidden="true">
                <Icon name="sparkle" size={14} />
              </span>
              <span className="as-typing__bubble" aria-hidden="true">
                <span className="as-typing__dot" />
                <span className="as-typing__dot" />
                <span className="as-typing__dot" />
              </span>
              <span>Searching the knowledge base…</span>
            </div>
          )}
        </div>

        {suggested.length > 0 && (
          <div className="as-suggest" aria-label="Suggested questions">
            <span className="as-suggest__label">Try asking</span>
            {suggested.map((question) => (
              <button
                key={question}
                type="button"
                className="as-suggest__chip"
                onClick={() => ask(question)}
                disabled={loading}
              >
                {question}
              </button>
            ))}
          </div>
        )}

        <form className="as-composer" onSubmit={submit}>
          <label htmlFor="as-message" className="visually-hidden">Your question</label>
          <input
            ref={inputRef}
            id="as-message"
            className="as-input"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Ask about plans, claims, first steps or support…"
            autoComplete="off"
            maxLength={600}
            enterKeyHint="send"
          />
          <button className="as-send" type="submit" disabled={!draft.trim() || loading}>
            <span>{loading ? 'Thinking' : 'Send'}</span>
            <Icon name="arrow-right" size={17} />
          </button>
        </form>

        <p className="as-secure">
          <Icon name="lock" size={13} />
          <span>
            Please do not share ID numbers, banking details or passwords. Answers can be pre-written or drawn from
            Fidelity’s knowledge base. For urgent help, call <a href={EMERGENCY_HREF}>{EMERGENCY_PHONE}</a>.
          </span>
        </p>
      </div>

      <div className="as-page-foot">
        <button type="button" className="as-reset" onClick={reset} disabled={messages.length === 1}>
          Clear conversation
        </button>
        <span>Demonstration only — not a substitute for professional care.</span>
      </div>
    </Section>
  )
}
