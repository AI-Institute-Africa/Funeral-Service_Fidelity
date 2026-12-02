-- Older installations created this schema model through db push. Fresh
-- migration-only installations need the existing Case Workspace table too.
CREATE TABLE IF NOT EXISTS "operation_cases" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "case_type" TEXT NOT NULL,
    "customer_name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "deceased_name" TEXT NOT NULL,
    "date_of_death" TEXT NOT NULL,
    "service_location" TEXT NOT NULL,
    "branch" TEXT NOT NULL DEFAULT 'Harare',
    "funeral_at" TEXT,
    "funeral_location" TEXT NOT NULL,
    "coordinator" TEXT NOT NULL DEFAULT '',
    "priority" TEXT NOT NULL DEFAULT 'standard',
    "priority_reason" TEXT NOT NULL DEFAULT '',
    "closure_reason" TEXT,
    "status" TEXT NOT NULL DEFAULT 'new',
    "policy_reference" TEXT,
    "intake_channel" TEXT,
    "post_mortem" TEXT NOT NULL DEFAULT 'pending',
    "stages" JSONB NOT NULL DEFAULT '[]',
    "checklist" JSONB NOT NULL DEFAULT '[]',
    "documents" JSONB NOT NULL DEFAULT '[]',
    "movements" JSONB NOT NULL DEFAULT '[]',
    "quotes" JSONB NOT NULL DEFAULT '[]',
    "payments" JSONB NOT NULL DEFAULT '[]',
    "contributions" JSONB NOT NULL DEFAULT '[]',
    "wallet_goal" JSONB,
    "demo" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "operation_cases_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "operation_cases" ADD COLUMN IF NOT EXISTS "closure_reason" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "operation_cases_reference_key" ON "operation_cases"("reference");

CREATE TABLE "funeral_surveys" (
    "id" UUID NOT NULL,
    "case_id" TEXT NOT NULL,
    "scheduled_at" TIMESTAMP(3) NOT NULL,
    "next_attempt_at" TIMESTAMP(3),
    "sent_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3),
    "last_error" TEXT,

    CONSTRAINT "funeral_surveys_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "funeral_surveys_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "operation_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "funeral_surveys_case_id_key" ON "funeral_surveys"("case_id");
CREATE INDEX "funeral_surveys_next_attempt_at_idx" ON "funeral_surveys"("next_attempt_at");

CREATE TABLE "funeral_survey_responses" (
    "id" UUID NOT NULL,
    "survey_id" UUID NOT NULL,
    "submission_id" UUID NOT NULL,
    "overall" INTEGER NOT NULL CHECK ("overall" BETWEEN 1 AND 5),
    "communication" INTEGER CHECK ("communication" BETWEEN 1 AND 5),
    "care" INTEGER CHECK ("care" BETWEEN 1 AND 5),
    "coordination" INTEGER CHECK ("coordination" BETWEEN 1 AND 5),
    "comment" TEXT,
    "submitted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "funeral_survey_responses_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "funeral_survey_responses_survey_id_fkey" FOREIGN KEY ("survey_id") REFERENCES "funeral_surveys"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "funeral_survey_responses_survey_id_submission_id_key" ON "funeral_survey_responses"("survey_id", "submission_id");
CREATE INDEX "funeral_survey_responses_survey_id_submitted_at_idx" ON "funeral_survey_responses"("survey_id", "submitted_at");
