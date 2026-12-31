-- Supplier pada Sales Order, supaya bisa diteruskan ke Purchase Order. Aman diulang.
ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS supplier_id uuid;
ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS supplier_name text;
