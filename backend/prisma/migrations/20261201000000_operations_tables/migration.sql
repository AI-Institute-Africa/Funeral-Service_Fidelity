-- The operation_* tables were in the Prisma schema but no migration created them, so a database built from migrations alone
-- lacked them. IF NOT EXISTS keeps this safe for databases that already have them from an earlier `prisma db push`.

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

-- CreateTable
CREATE TABLE IF NOT EXISTS "operation_policies" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "customer_name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "product" TEXT NOT NULL,
    "covered_members" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "requested_services" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "application_channel" TEXT,
    "application_location" TEXT,
    "status" TEXT NOT NULL DEFAULT 'submitted',
    "checks" JSONB NOT NULL DEFAULT '{}',
    "effective_date" TEXT,
    "responsible_staff" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "demo" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "operation_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "operation_catalogue_items" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "operation_catalogue_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "operation_exhumations" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "customer_name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "deceased_name" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "destination_address" TEXT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "requested_at" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'new',
    "estimated_cost" DECIMAL(10,2),
    "quoted_price" DECIMAL(10,2),
    "permit_reference" TEXT NOT NULL DEFAULT '',
    "permit_status" TEXT NOT NULL DEFAULT 'pending',
    "requirements" JSONB NOT NULL DEFAULT '[]',
    "notes" TEXT NOT NULL DEFAULT '',
    "demo" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "operation_exhumations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "operation_token_charges" (
    "feature" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "amount" DECIMAL(10,2),

    CONSTRAINT "operation_token_charges_pkey" PRIMARY KEY ("feature")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "operation_audit_entries" (
    "id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "demo" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "operation_audit_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "operation_cases_reference_key" ON "operation_cases"("reference");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "operation_policies_reference_key" ON "operation_policies"("reference");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "operation_exhumations_reference_key" ON "operation_exhumations"("reference");
