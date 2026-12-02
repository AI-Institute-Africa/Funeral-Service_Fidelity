CREATE TYPE "ConsentChannel" AS ENUM ('WHATSAPP', 'SMS', 'EMAIL');
CREATE TYPE "ConsentPurpose" AS ENUM ('PRODUCT_ADVERTS', 'DEALS_OFFERS', 'PARTNER_OFFERS', 'SURVEYS_RESEARCH');
CREATE TYPE "ConsentState" AS ENUM ('GRANTED', 'WITHDRAWN', 'LAPSED');
CREATE TYPE "DataRequestType" AS ENUM ('ACCESS', 'CORRECTION', 'DELETION', 'OBJECTION', 'WITHDRAW');
CREATE TYPE "DataRequestStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'CLOSED');

ALTER TABLE "alert_outbox" ADD COLUMN "marketing_purpose" TEXT, ADD COLUMN "consent_record_id" TEXT, ADD COLUMN "campaign_id" TEXT;

CREATE TABLE "contacts" (
  "id" UUID NOT NULL,
  "phone" TEXT NOT NULL,
  "phone_hash" TEXT NOT NULL,
  "user_id" UUID,
  "display_name" TEXT,
  "language" TEXT NOT NULL DEFAULT 'en',
  "source" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_response_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reconfirm_asked_at" TIMESTAMP(3),
  "withdrawn_all_at" TIMESTAMP(3),
  CONSTRAINT "contacts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "contacts_phone_key" ON "contacts"("phone");
CREATE UNIQUE INDEX "contacts_phone_hash_key" ON "contacts"("phone_hash");

CREATE TABLE "consent_records" (
  "id" UUID NOT NULL,
  "contact_id" UUID,
  "phone_hash" TEXT NOT NULL,
  "purpose" "ConsentPurpose" NOT NULL,
  "channel" "ConsentChannel" NOT NULL,
  "state" "ConsentState" NOT NULL,
  "notice_version" INTEGER NOT NULL,
  "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "source" TEXT NOT NULL,
  "method" TEXT NOT NULL,
  "evidence" JSONB,
  "expires_at" TIMESTAMP(3),
  "ip" TEXT,
  CONSTRAINT "consent_records_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "consent_records_contact_id_purpose_channel_at_idx" ON "consent_records"("contact_id", "purpose", "channel", "at");
CREATE INDEX "consent_records_phone_hash_idx" ON "consent_records"("phone_hash");
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- History is never rewritten. The one allowed change is detaching the contact when a profile is deleted.
CREATE FUNCTION consent_records_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.contact_id IS NULL AND (to_jsonb(NEW) - 'contact_id') = (to_jsonb(OLD) - 'contact_id') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'consent_records is append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER consent_records_no_change BEFORE UPDATE OR DELETE ON "consent_records"
  FOR EACH ROW EXECUTE FUNCTION consent_records_guard();

CREATE TABLE "suppression_entries" (
  "id" UUID NOT NULL,
  "phone_hash" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "suppression_entries_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "suppression_entries_phone_hash_scope_key" ON "suppression_entries"("phone_hash", "scope");

CREATE TABLE "privacy_notices" (
  "id" UUID NOT NULL,
  "version" INTEGER NOT NULL,
  "language" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "published_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "privacy_notices_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "privacy_notices_version_language_key" ON "privacy_notices"("version", "language");

CREATE TABLE "message_send_log" (
  "id" UUID NOT NULL,
  "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "phone_hash" TEXT NOT NULL,
  "contact_id" UUID,
  "channel" "ConsentChannel" NOT NULL,
  "purpose" "ConsentPurpose" NOT NULL,
  "allowed" BOOLEAN NOT NULL,
  "failed_step" INTEGER,
  "reason" TEXT,
  "consent_record_id" TEXT,
  "campaign_id" TEXT,
  CONSTRAINT "message_send_log_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "message_send_log_phone_hash_at_idx" ON "message_send_log"("phone_hash", "at");
CREATE INDEX "message_send_log_allowed_at_idx" ON "message_send_log"("allowed", "at");

CREATE TABLE "data_subject_requests" (
  "id" UUID NOT NULL,
  "contact_id" UUID,
  "phone_hash" TEXT NOT NULL,
  "type" "DataRequestType" NOT NULL,
  "status" "DataRequestStatus" NOT NULL DEFAULT 'OPEN',
  "note" TEXT,
  "due_at" TIMESTAMP(3) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closed_at" TIMESTAMP(3),
  "handled_by" UUID,
  CONSTRAINT "data_subject_requests_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "data_subject_requests_status_due_at_idx" ON "data_subject_requests"("status", "due_at");
ALTER TABLE "data_subject_requests" ADD CONSTRAINT "data_subject_requests_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "consent_invites" (
  "id" UUID NOT NULL,
  "token_hash" TEXT NOT NULL,
  "created_by_user_id" UUID NOT NULL,
  "kind" TEXT NOT NULL,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "used_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "consent_invites_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "consent_invites_token_hash_key" ON "consent_invites"("token_hash");
ALTER TABLE "consent_invites" ADD CONSTRAINT "consent_invites_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "campaigns" (
  "id" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "purpose" "ConsentPurpose" NOT NULL,
  "channel" "ConsentChannel" NOT NULL,
  "body" TEXT NOT NULL,
  "created_by" UUID NOT NULL,
  "approved_by" UUID,
  "approved_at" TIMESTAMP(3),
  "template_approved" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "campaigns_pkey" PRIMARY KEY ("id")
);

-- Draft notice, version 1. The wording is a placeholder until Fidelity's legal adviser approves it (decision D16).
-- Shona and Ndebele fall back to English until translated and reviewed.
INSERT INTO "privacy_notices" ("id", "version", "language", "title", "body") VALUES (
  gen_random_uuid(), 1, 'en', 'How Fidelity uses your contact details (DRAFT, pending legal approval)',
  E'Fidelity Life Assurance of Zimbabwe will use your number only for the choices you tick below. Every box starts unticked.\n\nYou can change or withdraw any choice at any time in your privacy centre, by replying STOP to any message, or through customer service. Withdrawing stops all adverts at once. Messages we must send you about your policy or a funeral case continue.\n\nIf you withdraw everything, we delete your marketing profile after 12 months and keep only a coded record of your number so we never add you again by mistake.\n\nYou can ask to see, correct, delete or object to the use of your data. Fidelity does not give your details to partners.'
);

-- Existing opt-outs (alert_opt_outs) are not copied: the send-time check reads that table as well as suppression_entries,
-- so no STOP already received can be lost.
