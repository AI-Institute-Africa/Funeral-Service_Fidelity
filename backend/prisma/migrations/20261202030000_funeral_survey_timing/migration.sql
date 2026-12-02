BEGIN;

-- Remove the old 48-hour wait from pending surveys and preserve any scheduled retry.
UPDATE "funeral_surveys"
SET "scheduled_at" = "scheduled_at" - INTERVAL '48 hours',
    "next_attempt_at" = CASE
      WHEN "next_attempt_at" = "scheduled_at" THEN "scheduled_at" - INTERVAL '48 hours'
      ELSE "next_attempt_at"
    END
WHERE "sent_at" IS NULL AND "next_attempt_at" IS NOT NULL;

-- Give open surveys the new seven-day window while honoring closures that already occurred.
UPDATE "funeral_surveys"
SET "expires_at" = "sent_at" + INTERVAL '168 hours'
WHERE "expires_at" > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
  AND "expires_at" = "sent_at" + INTERVAL '48 hours';

COMMIT;
