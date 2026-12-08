CREATE TYPE "FuneralAssetStatus" AS ENUM ('ACTIVE', 'MAINTENANCE', 'RETIRED');
CREATE TYPE "FuneralInventoryCategory" AS ENUM ('COFFIN', 'OTHER');
CREATE TYPE "FuneralInventoryStatus" AS ENUM ('ACTIVE', 'INACTIVE');

CREATE TABLE "funeral_assets" (
    "id" UUID NOT NULL,
    "asset_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "status" "FuneralAssetStatus" NOT NULL DEFAULT 'ACTIVE',
    "description" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "funeral_assets_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "funeral_assets_asset_code_key" ON "funeral_assets"("asset_code");
CREATE INDEX "funeral_assets_category_status_idx" ON "funeral_assets"("category", "status");

CREATE TABLE "funeral_inventory_items" (
    "id" UUID NOT NULL,
    "item_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "FuneralInventoryCategory" NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'each',
    "quantity_on_hand" INTEGER NOT NULL DEFAULT 0,
    "reorder_level" INTEGER NOT NULL DEFAULT 0,
    "status" "FuneralInventoryStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "funeral_inventory_items_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "funeral_inventory_items_item_code_key" ON "funeral_inventory_items"("item_code");
CREATE INDEX "funeral_inventory_items_category_status_idx" ON "funeral_inventory_items"("category", "status");

CREATE TABLE "funeral_case_resource_assignments" (
    "id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "driver_name" TEXT,
    "vehicle_asset_id" UUID,
    "coffin_inventory_item_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "funeral_case_resource_assignments_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "funeral_case_resource_assignments_case_id_key" ON "funeral_case_resource_assignments"("case_id");
CREATE INDEX "funeral_case_resource_assignments_vehicle_asset_id_idx" ON "funeral_case_resource_assignments"("vehicle_asset_id");
CREATE INDEX "funeral_case_resource_assignments_coffin_inventory_item_id_idx" ON "funeral_case_resource_assignments"("coffin_inventory_item_id");

ALTER TABLE "funeral_case_resource_assignments"
    ADD CONSTRAINT "funeral_case_resource_assignments_case_id_fkey"
    FOREIGN KEY ("case_id") REFERENCES "funeral_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "funeral_case_resource_assignments"
    ADD CONSTRAINT "funeral_case_resource_assignments_vehicle_asset_id_fkey"
    FOREIGN KEY ("vehicle_asset_id") REFERENCES "funeral_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "funeral_case_resource_assignments"
    ADD CONSTRAINT "funeral_case_resource_assignments_coffin_inventory_item_id_fkey"
    FOREIGN KEY ("coffin_inventory_item_id") REFERENCES "funeral_inventory_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
