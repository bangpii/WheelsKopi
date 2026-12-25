-- Sales Order manual (form kertas dari sales). Berdiri sendiri: tidak mengubah
-- stok, kas, maupun Sellout. Aman dijalankan berulang.
CREATE TABLE IF NOT EXISTS sales_orders (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id         uuid,
    number           text NOT NULL,
    order_date       date NOT NULL DEFAULT CURRENT_DATE,
    customer_name    text NOT NULL,
    contact_person   text,
    address          text,
    received_by      text,
    items            jsonb NOT NULL DEFAULT '[]'::jsonb,
    total            numeric(18,2) NOT NULL DEFAULT 0,
    payment_system   text,
    approval         text,
    delivery         text,
    delivery_date    date,
    delivery_note_no text,
    invoice_no       text,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sales_orders_store_idx ON sales_orders (store_id, order_date DESC);
