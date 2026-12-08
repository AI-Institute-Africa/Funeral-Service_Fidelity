CREATE TYPE "FuneralAssetInspectionStatus" AS ENUM ('PENDING_INSPECTION', 'TESTING_IN_PROGRESS', 'QUALITY_APPROVED', 'REJECTED');
CREATE TYPE "FuneralAssetSerialStatus" AS ENUM ('ACTIVE', 'FAULTY', 'UNDER_REPAIR', 'CONDEMNED', 'DISPOSED', 'MISSING', 'ISSUED');
CREATE TYPE "FuneralAssetMaintenanceStatus" AS ENUM ('SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'OVERDUE');
CREATE TYPE "FuneralStockMovementType" AS ENUM ('RECEIPT', 'ISSUE', 'RESERVATION', 'RELEASE', 'ADJUSTMENT');

ALTER TABLE "funeral_assets"
    ADD COLUMN "item_type" TEXT NOT NULL DEFAULT 'Asset',
    ADD COLUMN "department" TEXT,
    ADD COLUMN "acquisition_date" DATE,
    ADD COLUMN "unit_cost" DECIMAL(15,2) NOT NULL DEFAULT 0,
    ADD COLUMN "acquisition_cost" DECIMAL(15,2) NOT NULL DEFAULT 0,
    ADD COLUMN "useful_life_years" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "quantity_expected" INTEGER,
    ADD COLUMN "quantity_delivered" INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN "supplier_name" TEXT,
    ADD COLUMN "delivery_note_number" TEXT,
    ADD COLUMN "invoice_number" TEXT,
    ADD COLUMN "procurement_reference" TEXT,
    ADD COLUMN "inspection_status" "FuneralAssetInspectionStatus" NOT NULL DEFAULT 'PENDING_INSPECTION',
    ADD COLUMN "technician_name" TEXT,
    ADD COLUMN "inspection_date" DATE,
    ADD COLUMN "inspection_notes" TEXT,
    ADD COLUMN "quality_test_passed" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "approval_document_1" TEXT,
    ADD COLUMN "approval_document_2" TEXT,
    ADD COLUMN "approval_document_3" TEXT,
    ADD COLUMN "is_cleared" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "funeral_assets" ALTER COLUMN "quantity_delivered" SET DEFAULT 0;
CREATE INDEX "funeral_assets_item_type_status_idx" ON "funeral_assets"("item_type", "status");

ALTER TABLE "funeral_inventory_items"
    ADD COLUMN "description" TEXT,
    ADD COLUMN "location_bin" TEXT,
    ADD COLUMN "supplier_name" TEXT,
    ADD COLUMN "unit_cost" DECIMAL(15,2) NOT NULL DEFAULT 0;

CREATE TABLE "funeral_asset_serial_numbers" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "serial_number" TEXT NOT NULL,
    "barcode" TEXT,
    "status" "FuneralAssetSerialStatus" NOT NULL DEFAULT 'ACTIVE',
    "custodian" TEXT,
    "location" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "funeral_asset_serial_numbers_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "funeral_asset_serial_numbers_asset_id_serial_number_key" ON "funeral_asset_serial_numbers"("asset_id", "serial_number");
CREATE INDEX "funeral_asset_serial_numbers_status_location_idx" ON "funeral_asset_serial_numbers"("status", "location");
ALTER TABLE "funeral_asset_serial_numbers" ADD CONSTRAINT "funeral_asset_serial_numbers_asset_id_fkey"
    FOREIGN KEY ("asset_id") REFERENCES "funeral_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "funeral_asset_maintenance" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "scheduled_at" DATE NOT NULL,
    "performed_at" DATE,
    "cost" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "status" "FuneralAssetMaintenanceStatus" NOT NULL DEFAULT 'SCHEDULED',
    "performed_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "funeral_asset_maintenance_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "funeral_asset_maintenance_asset_id_scheduled_at_idx" ON "funeral_asset_maintenance"("asset_id", "scheduled_at");
ALTER TABLE "funeral_asset_maintenance" ADD CONSTRAINT "funeral_asset_maintenance_asset_id_fkey"
    FOREIGN KEY ("asset_id") REFERENCES "funeral_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "funeral_asset_custody" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "custodian" TEXT NOT NULL,
    "issue_date" DATE NOT NULL,
    "return_date" DATE,
    "location" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "funeral_asset_custody_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "funeral_asset_custody_asset_id_issue_date_idx" ON "funeral_asset_custody"("asset_id", "issue_date");
ALTER TABLE "funeral_asset_custody" ADD CONSTRAINT "funeral_asset_custody_asset_id_fkey"
    FOREIGN KEY ("asset_id") REFERENCES "funeral_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "funeral_asset_documents" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "document_type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "reference" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "funeral_asset_documents_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "funeral_asset_documents_asset_id_created_at_idx" ON "funeral_asset_documents"("asset_id", "created_at");
ALTER TABLE "funeral_asset_documents" ADD CONSTRAINT "funeral_asset_documents_asset_id_fkey"
    FOREIGN KEY ("asset_id") REFERENCES "funeral_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "funeral_goods_received_entries" (
    "id" UUID NOT NULL,
    "entry_number" TEXT NOT NULL,
    "received_at" DATE NOT NULL,
    "goods_received" TEXT NOT NULL,
    "supplier" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "quantity_expected" INTEGER,
    "outstanding" INTEGER NOT NULL DEFAULT 0,
    "purchase_order" TEXT NOT NULL,
    "bin_location" TEXT,
    "receiver" TEXT NOT NULL,
    "checker" TEXT NOT NULL,
    "cross_reference" TEXT,
    "remarks" TEXT,
    "asset_id" UUID,
    "inventory_item_id" UUID,
    "created_by_user_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "funeral_goods_received_entries_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "funeral_goods_received_entries_entry_number_key" ON "funeral_goods_received_entries"("entry_number");
CREATE INDEX "funeral_goods_received_entries_received_at_supplier_idx" ON "funeral_goods_received_entries"("received_at", "supplier");
ALTER TABLE "funeral_goods_received_entries" ADD CONSTRAINT "funeral_goods_received_entries_asset_id_fkey"
    FOREIGN KEY ("asset_id") REFERENCES "funeral_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "funeral_goods_received_entries" ADD CONSTRAINT "funeral_goods_received_entries_inventory_item_id_fkey"
    FOREIGN KEY ("inventory_item_id") REFERENCES "funeral_inventory_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "funeral_stock_movements" (
    "id" UUID NOT NULL,
    "inventory_item_id" UUID NOT NULL,
    "movement_type" "FuneralStockMovementType" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "occurred_at" DATE NOT NULL,
    "reference" TEXT,
    "from_to" TEXT,
    "remarks" TEXT,
    "case_id" UUID,
    "actor_user_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "funeral_stock_movements_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "funeral_stock_movements_inventory_item_id_occurred_at_idx" ON "funeral_stock_movements"("inventory_item_id", "occurred_at");
CREATE INDEX "funeral_stock_movements_movement_type_occurred_at_idx" ON "funeral_stock_movements"("movement_type", "occurred_at");
ALTER TABLE "funeral_stock_movements" ADD CONSTRAINT "funeral_stock_movements_inventory_item_id_fkey"
    FOREIGN KEY ("inventory_item_id") REFERENCES "funeral_inventory_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "funeral_stock_movements" ADD CONSTRAINT "funeral_stock_movements_case_id_fkey"
    FOREIGN KEY ("case_id") REFERENCES "funeral_cases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "funeral_issue_records" (
    "id" UUID NOT NULL,
    "entry_number" TEXT NOT NULL,
    "issued_at" DATE NOT NULL,
    "urgency" TEXT NOT NULL DEFAULT 'NORMAL',
    "target_date" DATE,
    "item_description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "requesting_location" TEXT NOT NULL,
    "location_reference" TEXT,
    "item_class" TEXT,
    "issuer" TEXT NOT NULL,
    "receiver_details" TEXT NOT NULL,
    "remarks" TEXT,
    "asset_id" UUID,
    "inventory_item_id" UUID,
    "case_id" UUID,
    "created_by_user_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "funeral_issue_records_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "funeral_issue_records_entry_number_key" ON "funeral_issue_records"("entry_number");
CREATE INDEX "funeral_issue_records_issued_at_urgency_idx" ON "funeral_issue_records"("issued_at", "urgency");
ALTER TABLE "funeral_issue_records" ADD CONSTRAINT "funeral_issue_records_asset_id_fkey"
    FOREIGN KEY ("asset_id") REFERENCES "funeral_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "funeral_issue_records" ADD CONSTRAINT "funeral_issue_records_inventory_item_id_fkey"
    FOREIGN KEY ("inventory_item_id") REFERENCES "funeral_inventory_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "funeral_issue_records" ADD CONSTRAINT "funeral_issue_records_case_id_fkey"
    FOREIGN KEY ("case_id") REFERENCES "funeral_cases"("id") ON DELETE SET NULL ON UPDATE CASCADE;
