CREATE TYPE "StaffRole" AS ENUM (
  'SUPER_ADMIN','BRANCH_MANAGER','FUNERAL_OPERATIONS','FUNERAL_DIRECTOR','STREAMING_OPERATOR','FLEET_MANAGER',
  'DRIVER','STORES_CLERK','FINANCE','MARKETING','CUSTOMER_SERVICE','PRIVACY_OFFICER','MANAGEMENT_VIEWER'
);

CREATE TABLE "branches" (
  "id" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "branches_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "branches_name_key" ON "branches"("name");

CREATE TABLE "user_role_assignments" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "role" "StaffRole" NOT NULL,
  "branch_id" UUID,
  "granted_by" UUID,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "user_role_assignments_pkey" PRIMARY KEY ("id")
);
-- A null branch means "all branches"; two partial indexes stop a role being granted twice either way.
CREATE UNIQUE INDEX "user_role_assignments_user_id_role_branch_id_key" ON "user_role_assignments"("user_id","role","branch_id") WHERE "branch_id" IS NOT NULL;
CREATE UNIQUE INDEX "user_role_assignments_user_id_role_all_branches_key" ON "user_role_assignments"("user_id","role") WHERE "branch_id" IS NULL;
CREATE INDEX "user_role_assignments_user_id_idx" ON "user_role_assignments"("user_id");
ALTER TABLE "user_role_assignments" ADD CONSTRAINT "user_role_assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_role_assignments" ADD CONSTRAINT "user_role_assignments_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "funeral_cases" ADD COLUMN "branch_id" UUID;
ALTER TABLE "funeral_cases" ADD CONSTRAINT "funeral_cases_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "operation_cases" ADD COLUMN "branch_id" UUID;
ALTER TABLE "operation_cases" ADD CONSTRAINT "operation_cases_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "audit_events" (
  "seq" BIGSERIAL NOT NULL,
  "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "actor_id" TEXT,
  "actor_role" TEXT,
  "action" TEXT NOT NULL,
  "entity_type" TEXT NOT NULL,
  "entity_id" TEXT,
  "reason" TEXT,
  "detail" JSONB,
  "ip" TEXT,
  "prev_hash" TEXT NOT NULL,
  "hash" TEXT NOT NULL,
  CONSTRAINT "audit_events_pkey" PRIMARY KEY ("seq")
);
CREATE INDEX "audit_events_entity_type_entity_id_idx" ON "audit_events"("entity_type","entity_id");
CREATE INDEX "audit_events_actor_id_at_idx" ON "audit_events"("actor_id","at");

-- Nobody, including the super admin, can edit or delete an audit entry.
CREATE FUNCTION audit_events_block_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER audit_events_no_update BEFORE UPDATE OR DELETE ON "audit_events"
  FOR EACH ROW EXECUTE FUNCTION audit_events_block_change();
CREATE TRIGGER audit_events_no_truncate BEFORE TRUNCATE ON "audit_events"
  FOR EACH STATEMENT EXECUTE FUNCTION audit_events_block_change();

-- Existing super admins keep their role. Other staff get no role until a super admin assigns one (least privilege).
INSERT INTO "user_role_assignments" ("id","user_id","role")
SELECT gen_random_uuid(), a."user_id", 'SUPER_ADMIN' FROM "admins" a WHERE a."is_super_admin" = true;

-- Branches that already appear on operation cases.
INSERT INTO "branches" ("id","name") SELECT gen_random_uuid(), b FROM (SELECT DISTINCT "branch" AS b FROM "operation_cases") x WHERE b <> '';
UPDATE "operation_cases" c SET "branch_id" = b."id" FROM "branches" b WHERE b."name" = c."branch";
