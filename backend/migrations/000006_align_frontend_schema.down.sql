ALTER TABLE audit_logs DROP COLUMN IF EXISTS message;

UPDATE finance_store_days
SET number = 'FS-LEGACY-' || id::text
WHERE number IS NULL;

ALTER TABLE finance_store_days ALTER COLUMN number SET NOT NULL;
ALTER TABLE finance_store_days DROP COLUMN IF EXISTS closed_by_name;

ALTER TABLE daily_spends DROP COLUMN IF EXISTS category;
ALTER TABLE daily_spends DROP COLUMN IF EXISTS employee_name;

UPDATE daily_spends
SET number = 'DS-LEGACY-' || id::text
WHERE number IS NULL;

ALTER TABLE daily_spends ALTER COLUMN number SET NOT NULL;

ALTER TABLE receipts DROP COLUMN IF EXISTS manual_up;
ALTER TABLE receipts DROP COLUMN IF EXISTS address;

ALTER TABLE purchase_order_items
    DROP COLUMN IF EXISTS item_code,
    DROP COLUMN IF EXISTS brand,
    DROP COLUMN IF EXISTS product_type,
    DROP COLUMN IF EXISTS ring,
    DROP COLUMN IF EXISTS wide,
    DROP COLUMN IF EXISTS hole,
    DROP COLUMN IF EXISTS et,
    DROP COLUMN IF EXISTS item_label,
    DROP COLUMN IF EXISTS standard_price,
    DROP COLUMN IF EXISTS discount_percent,
    DROP COLUMN IF EXISTS disc_type_cash,
    DROP COLUMN IF EXISTS dealer_price,
    DROP COLUMN IF EXISTS dprice,
    DROP COLUMN IF EXISTS raw_price,
    DROP COLUMN IF EXISTS raw_case,
    DROP COLUMN IF EXISTS ssw_disc,
    DROP COLUMN IF EXISTS ssw_disc2,
    DROP COLUMN IF EXISTS raw_price_after_disc,
    DROP COLUMN IF EXISTS shipping_fee,
    DROP COLUMN IF EXISTS ship_fee_per_set,
    DROP COLUMN IF EXISTS sub_total_modal_tp,
    DROP COLUMN IF EXISTS modal_per_set,
    DROP COLUMN IF EXISTS payment_cash,
    DROP COLUMN IF EXISTS up,
    DROP COLUMN IF EXISTS modal_toko,
    DROP COLUMN IF EXISTS notes;

ALTER TABLE purchase_orders
    DROP COLUMN IF EXISTS bon_number,
    DROP COLUMN IF EXISTS manual_up,
    DROP COLUMN IF EXISTS payment_tipe,
    DROP COLUMN IF EXISTS stock_owner,
    DROP COLUMN IF EXISTS bulan,
    DROP COLUMN IF EXISTS lunas,
    DROP COLUMN IF EXISTS shipping_fee,
    DROP COLUMN IF EXISTS total_price,
    DROP COLUMN IF EXISTS arrival_date,
    DROP COLUMN IF EXISTS payment_date,
    DROP COLUMN IF EXISTS invoice_date;

DROP TABLE IF EXISTS product_brand_types;
DROP TABLE IF EXISTS product_brands;
DROP TABLE IF EXISTS product_rings;

ALTER TABLE products DROP COLUMN IF EXISTS goods_type;
ALTER TABLE products DROP COLUMN IF EXISTS gt_y_set;

ALTER TABLE product_categories DROP COLUMN IF EXISTS sort_order;
