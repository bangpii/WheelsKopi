ALTER TABLE products ADD COLUMN IF NOT EXISTS meta jsonb;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS meta jsonb;
ALTER TABLE receipts ADD COLUMN IF NOT EXISTS meta jsonb;
