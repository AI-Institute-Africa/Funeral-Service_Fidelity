BEGIN;

ALTER TABLE "operation_catalogue_items"
  ADD COLUMN "unit" TEXT NOT NULL DEFAULT 'unit',
  ADD COLUMN "price" DECIMAL(12, 2),
  ADD COLUMN "currency" VARCHAR(3) NOT NULL DEFAULT 'USD';

COMMIT;
