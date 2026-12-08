CREATE TYPE "FuneralCaseTaskStatus" AS ENUM ('ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'BLOCKED');

CREATE TABLE "funeral_case_tasks" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "case_id" UUID NOT NULL,
    "assigned_to_user_id" UUID NOT NULL,
    "created_by_user_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "priority" TEXT NOT NULL DEFAULT 'NORMAL',
    "status" "FuneralCaseTaskStatus" NOT NULL DEFAULT 'ASSIGNED',
    "due_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "funeral_case_tasks_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "funeral_case_task_updates" (
    "id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "actor_user_id" UUID,
    "source" TEXT NOT NULL,
    "status" "FuneralCaseTaskStatus" NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "funeral_case_task_updates_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "funeral_case_tasks_code_key" ON "funeral_case_tasks"("code");
CREATE INDEX "funeral_case_tasks_assigned_to_user_id_status_due_at_idx" ON "funeral_case_tasks"("assigned_to_user_id", "status", "due_at");
CREATE INDEX "funeral_case_tasks_case_id_created_at_idx" ON "funeral_case_tasks"("case_id", "created_at");
CREATE INDEX "funeral_case_task_updates_task_id_created_at_idx" ON "funeral_case_task_updates"("task_id", "created_at");

ALTER TABLE "funeral_case_tasks"
    ADD CONSTRAINT "funeral_case_tasks_case_id_fkey"
    FOREIGN KEY ("case_id") REFERENCES "funeral_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "funeral_case_tasks"
    ADD CONSTRAINT "funeral_case_tasks_assigned_to_user_id_fkey"
    FOREIGN KEY ("assigned_to_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "funeral_case_tasks"
    ADD CONSTRAINT "funeral_case_tasks_created_by_user_id_fkey"
    FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "funeral_case_task_updates"
    ADD CONSTRAINT "funeral_case_task_updates_task_id_fkey"
    FOREIGN KEY ("task_id") REFERENCES "funeral_case_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "funeral_case_task_updates"
    ADD CONSTRAINT "funeral_case_task_updates_actor_user_id_fkey"
    FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
