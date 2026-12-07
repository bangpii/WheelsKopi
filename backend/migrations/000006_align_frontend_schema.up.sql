ALTER TABLE product_categories
    ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0;

ALTER TABLE products
    ADD COLUMN IF NOT EXISTS goods_type text,
    ADD COLUMN IF NOT EXISTS gt_y_set integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS product_brands (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   uuid REFERENCES tenants(id) ON DELETE CASCADE,
    kind        text NOT NULL DEFAULT 'Ban' CHECK (kind IN ('Ban', 'Others', 'Sorted')),
    name        text NOT NULL,
    sort_order  integer NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, kind, name)
);

CREATE INDEX IF NOT EXISTS idx_product_brands_tenant ON product_brands(tenant_id);

CREATE TABLE IF NOT EXISTS product_brand_types (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id    uuid NOT NULL REFERENCES product_brands(id) ON DELETE CASCADE,
    name        text NOT NULL,
    sort_order  integer NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (brand_id, name)
);

CREATE TABLE IF NOT EXISTS product_rings (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   uuid REFERENCES tenants(id) ON DELETE CASCADE,
    size        text NOT NULL,
    sort_order  integer NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, size)
);

CREATE INDEX IF NOT EXISTS idx_product_rings_tenant ON product_rings(tenant_id);

DROP TRIGGER IF EXISTS trg_product_brands_updated_at ON product_brands;
CREATE TRIGGER trg_product_brands_updated_at BEFORE UPDATE ON product_brands FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_product_brand_types_updated_at ON product_brand_types;
CREATE TRIGGER trg_product_brand_types_updated_at BEFORE UPDATE ON product_brand_types FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_product_rings_updated_at ON product_rings;
CREATE TRIGGER trg_product_rings_updated_at BEFORE UPDATE ON product_rings FOR EACH ROW EXECUTE FUNCTION set_updated_at();

INSERT INTO product_brands (tenant_id, kind, name)
SELECT DISTINCT p.tenant_id, 'Ban', td.tire_brand
FROM product_tire_details td
JOIN products p ON p.id = td.product_id
WHERE td.tire_brand IS NOT NULL AND btrim(td.tire_brand) <> ''
ON CONFLICT DO NOTHING;

INSERT INTO product_brand_types (brand_id, name)
SELECT DISTINCT pb.id, td.tire_type
FROM product_tire_details td
JOIN products p ON p.id = td.product_id
JOIN product_brands pb
    ON pb.tenant_id IS NOT DISTINCT FROM p.tenant_id
    AND pb.kind = 'Ban'
    AND pb.name = td.tire_brand
WHERE td.tire_type IS NOT NULL AND btrim(td.tire_type) <> ''
ON CONFLICT DO NOTHING;

INSERT INTO product_brands (tenant_id, kind, name)
SELECT DISTINCT p.tenant_id, p.kind, p.brand
FROM products p
WHERE p.kind IN ('Others', 'Sorted')
    AND p.brand IS NOT NULL
    AND btrim(p.brand) <> ''
ON CONFLICT DO NOTHING;

INSERT INTO product_rings (tenant_id, size)
SELECT DISTINCT p.tenant_id, p.ring
FROM products p
WHERE p.ring IS NOT NULL AND btrim(p.ring) <> ''
ON CONFLICT DO NOTHING;

ALTER TABLE purchase_orders
    ADD COLUMN IF NOT EXISTS bon_number text,
    ADD COLUMN IF NOT EXISTS manual_up numeric(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS payment_tipe text,
    ADD COLUMN IF NOT EXISTS stock_owner text,
    ADD COLUMN IF NOT EXISTS bulan text,
    ADD COLUMN IF NOT EXISTS lunas text CHECK (lunas IS NULL OR lunas IN ('Lunas', 'Tidak Lunas')),
    ADD COLUMN IF NOT EXISTS shipping_fee numeric(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS total_price numeric(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS arrival_date date,
    ADD COLUMN IF NOT EXISTS payment_date date,
    ADD COLUMN IF NOT EXISTS invoice_date date;

ALTER TABLE purchase_order_items
    ADD COLUMN IF NOT EXISTS item_code text,
    ADD COLUMN IF NOT EXISTS brand text,
    ADD COLUMN IF NOT EXISTS product_type text,
    ADD COLUMN IF NOT EXISTS ring text,
    ADD COLUMN IF NOT EXISTS wide text,
    ADD COLUMN IF NOT EXISTS hole text,
    ADD COLUMN IF NOT EXISTS et text,
    ADD COLUMN IF NOT EXISTS item_label text,
    ADD COLUMN IF NOT EXISTS standard_price numeric(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS discount_percent numeric(5,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS disc_type_cash numeric(5,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS dealer_price numeric(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS dprice numeric(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS raw_price numeric(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS raw_case numeric(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS ssw_disc numeric(5,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS ssw_disc2 numeric(5,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS raw_price_after_disc numeric(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS shipping_fee numeric(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS ship_fee_per_set numeric(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS sub_total_modal_tp numeric(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS modal_per_set numeric(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS payment_cash numeric(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS up numeric(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS modal_toko numeric(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS notes text;

ALTER TABLE receipts
    ADD COLUMN IF NOT EXISTS manual_up numeric(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS address text;

ALTER TABLE daily_spends
    ADD COLUMN IF NOT EXISTS category text,
    ADD COLUMN IF NOT EXISTS employee_name text;

ALTER TABLE daily_spends
    ALTER COLUMN number DROP NOT NULL;

ALTER TABLE finance_store_days
    ADD COLUMN IF NOT EXISTS closed_by_name text;

ALTER TABLE finance_store_days
    ALTER COLUMN number DROP NOT NULL;

ALTER TABLE audit_logs
    ADD COLUMN IF NOT EXISTS message text;
