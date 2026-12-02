// Loaded before every test file so modules that read the environment at import time have what they need.
process.env.JWT_SECRET ||= 'test-only-secret-that-is-long-enough-to-pass-the-check'
process.env.MFA_ENCRYPTION_KEY ||= 'test-only-mfa-key-that-is-long-enough-to-pass'
process.env.ALERTS_ENABLED = 'false'
