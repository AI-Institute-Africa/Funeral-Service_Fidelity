import assert from 'node:assert/strict'
import test from 'node:test'
import { base32Decode, base32Encode, decryptSecret, encryptSecret, generateRecoveryCodes, hashRecoveryCode, stepFor, totpAt, verifyTotp } from './totp'

// RFC 6238 appendix B test secret ("12345678901234567890") and the 6-digit tail of its SHA-1 vectors.
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'))

test('TOTP matches the RFC 6238 test vectors', () => {
  assert.equal(totpAt(RFC_SECRET, stepFor(59_000)), '287082')
  assert.equal(totpAt(RFC_SECRET, stepFor(1_111_111_109_000)), '081804')
  assert.equal(totpAt(RFC_SECRET, stepFor(1_234_567_890_000)), '005924')
})

test('base32 round-trips', () => {
  const bytes = Buffer.from('fidelity-funeral')
  assert.deepEqual(base32Decode(base32Encode(bytes)), bytes)
})

test('a code is accepted one step either side, not two, and reports its step', () => {
  const now = 1_700_000_000_000
  const step = stepFor(now)
  assert.equal(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step), now), step)
  assert.equal(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step - 1), now), step - 1)
  assert.equal(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step + 1), now), step + 1)
  assert.equal(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step + 2), now), null)
  assert.equal(verifyTotp(RFC_SECRET, '12345', now), null)
  assert.equal(verifyTotp(RFC_SECRET, 'abcdef', now), null)
})

test('the stored secret is encrypted and only the right key reads it', () => {
  const key = 'k'.repeat(40)
  const stored = encryptSecret(RFC_SECRET, key)
  assert.ok(!stored.includes(RFC_SECRET))
  assert.equal(decryptSecret(stored, key), RFC_SECRET)
  assert.throws(() => decryptSecret(stored, 'j'.repeat(40)))
  assert.throws(() => encryptSecret(RFC_SECRET, 'short'))
})

test('recovery codes are unique, readable, and hash the same however they are typed', () => {
  const codes = generateRecoveryCodes(10)
  assert.equal(new Set(codes).size, 10)
  assert.ok(codes.every((code) => /^[A-Z2-9]{5}-[A-Z2-9]{5}$/.test(code)))
  const pepper = 'p'.repeat(40)
  assert.equal(hashRecoveryCode(codes[0], pepper), hashRecoveryCode(codes[0].toLowerCase().replace('-', ' '), pepper))
  assert.notEqual(hashRecoveryCode(codes[0], pepper), hashRecoveryCode(codes[1], pepper))
})
