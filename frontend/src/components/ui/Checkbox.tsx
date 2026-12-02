import { useId, type InputHTMLAttributes, type ReactNode } from 'react'

type CheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'id' | 'type'> & {
  checked: boolean
  onChange: (checked: boolean) => void
  /** The visible text. For consent boxes this is the plain-language choice. */
  children: ReactNode
  hint?: string
}

/** A labelled checkbox. The whole label is clickable and the hint is read out with it. */
export function Checkbox({ checked, onChange, children, hint, className, ...inputProps }: CheckboxProps) {
  const id = useId()
  const hintId = `${id}-hint`
  return (
    <div className={`checkbox${className ? ` ${className}` : ''}`}>
      <input
        {...inputProps}
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        aria-describedby={hint ? hintId : undefined}
      />
      <label htmlFor={id}>{children}</label>
      {hint && <small id={hintId} className="field__hint">{hint}</small>}
    </div>
  )
}
