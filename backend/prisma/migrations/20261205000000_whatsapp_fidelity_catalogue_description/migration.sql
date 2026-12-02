BEGIN;

ALTER TABLE "whatsapp_case_groups"
  ADD COLUMN "solutions_description_next_attempt_at" TIMESTAMP(3);

UPDATE "whatsapp_case_groups" g
SET "solutions_description_next_attempt_at" = CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
FROM "funeral_cases" f
WHERE f.id = g.case_id AND f.status NOT IN ('CANCELLED', 'COMPLETED')
  AND f.whatsapp_consent_at IS NOT NULL AND g.status = 'ACTIVE' AND g.group_jid IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "operation_cases" o
    WHERE (o.id = g.case_id::text OR o.reference = f.reference) AND o.status IN ('completed', 'closed', 'cancelled')
  );

CREATE INDEX "whatsapp_case_groups_solutions_description_due_idx"
  ON "whatsapp_case_groups"("solutions_description_next_attempt_at");

COMMIT;
