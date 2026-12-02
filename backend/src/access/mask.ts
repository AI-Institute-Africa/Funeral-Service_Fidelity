/** Masks a phone number, keeping the country prefix and the last two digits: +263********11 style. */
export function maskPhone(value: string | null | undefined): string {
  if (!value) return ''
  const digits = value.replace(/\s+/g, '')
  if (digits.length <= 6) return '*'.repeat(digits.length)
  return `${digits.slice(0, 4)}${'*'.repeat(digits.length - 6)}${digits.slice(-2)}`
}

/** Masks a national ID or passport number, keeping the last three characters. */
export function maskId(value: string | null | undefined): string {
  if (!value) return ''
  if (value.length <= 3) return '*'.repeat(value.length)
  return `${'*'.repeat(value.length - 3)}${value.slice(-3)}`
}

export function maskEmail(value: string | null | undefined): string {
  if (!value) return ''
  const [name, domain] = value.split('@')
  if (!domain) return '*'.repeat(value.length)
  return `${name.slice(0, 1)}***@${domain}`
}
