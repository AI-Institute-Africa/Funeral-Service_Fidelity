ALTER TABLE "operation_cases"
ADD COLUMN IF NOT EXISTS "operational_forms" JSONB NOT NULL DEFAULT '[]'::jsonb;
