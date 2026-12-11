-- The store's price-change warning for bulk price changes: the bulk screens flag every product whose new price moves by
-- more than this percent of its current price (up or down). Only a warning: nothing is refused. NULL = no warning.
-- Each bulk screen starts from this value; the user can change it for one run there.
ALTER TABLE "pricing_settings"
  ADD COLUMN "bulk_warn_percent" DECIMAL(7, 3) DEFAULT 20,
  ADD CONSTRAINT "pricing_settings_bulk_warn_percent_valid" CHECK ("bulk_warn_percent" IS NULL OR ("bulk_warn_percent" > 0 AND "bulk_warn_percent" <= 1000));
