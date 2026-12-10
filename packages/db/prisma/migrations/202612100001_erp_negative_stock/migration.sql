-- Negative ERP stock (dashboard "negative inventory"). An ERP row with a stock below 0 (the ERP sold more than it had)
-- is still stored as erp_stock = 0, so recon, availability, the catalogue stock and every export are unchanged.
-- The ERP's own value is kept here, so the dashboard can count those products and list them with how far below 0 they are.
-- NULL: the latest ERP stock was 0 or more (or the product was last applied before this column existed).
ALTER TABLE "products"
  ADD COLUMN "erp_negative_stock" INTEGER,
  ADD CONSTRAINT "product_erp_negative_stock_valid" CHECK ("erp_negative_stock" IS NULL OR "erp_negative_stock" < 0);

-- The dashboard count and list read only these few rows.
CREATE INDEX "products_tenant_erp_negative_stock_idx" ON "products" ("tenant_id", "erp_negative_stock")
  WHERE "erp_negative_stock" IS NOT NULL;
