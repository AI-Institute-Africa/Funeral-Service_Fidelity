import { Checkbox } from '@/components/ui/Checkbox'
import { CHANNELS, CHANNEL_LABELS, PURPOSES, PURPOSE_LABELS, type Choice } from './api'

const key = (choice: Choice) => `${choice.purpose}|${choice.channel}`

type ConsentChoicesProps = {
  value: Choice[]
  onChange: (choices: Choice[]) => void
  disabled?: boolean
}

/**
 * The consent boxes: every purpose on every channel is its own box, and every box starts unticked.
 * "No marketing at all" clears them in one step.
 */
export function ConsentChoices({ value, onChange, disabled }: ConsentChoicesProps) {
  const on = new Set(value.map(key))
  const toggle = (choice: Choice, checked: boolean) => {
    const next = new Set(on)
    if (checked) next.add(key(choice))
    else next.delete(key(choice))
    onChange([...next].map((entry) => { const [purpose, channel] = entry.split('|'); return { purpose, channel } as Choice }))
  }

  return (
    <fieldset className="consent-choices" disabled={disabled}>
      <legend>What you would like to hear about, and where</legend>
      {PURPOSES.map((purpose) => (
        <div className="consent-choices__row" key={purpose}>
          <p className="consent-choices__title">
            <strong>{PURPOSE_LABELS[purpose].title}</strong>
            <span className="muted">{PURPOSE_LABELS[purpose].detail}</span>
          </p>
          <div className="consent-choices__boxes">
            {CHANNELS.map((channel) => (
              <Checkbox key={channel} checked={on.has(key({ purpose, channel }))} onChange={(checked) => toggle({ purpose, channel }, checked)}>
                <span className="visually-hidden">{PURPOSE_LABELS[purpose].title} by </span>
                {CHANNEL_LABELS[channel]}
              </Checkbox>
            ))}
          </div>
        </div>
      ))}
      <button type="button" className="btn btn--outline" onClick={() => onChange([])}>No marketing at all</button>
    </fieldset>
  )
}
