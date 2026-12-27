ALTER TABLE trades
    ADD COLUMN IF NOT EXISTS product_id    uuid REFERENCES products(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS qty           integer NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS full_price    numeric(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS sale_price    numeric(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS sold_date     date,
    ADD COLUMN IF NOT EXISTS customer_name text,
    ADD COLUMN IF NOT EXISTS buyer_name    text;
