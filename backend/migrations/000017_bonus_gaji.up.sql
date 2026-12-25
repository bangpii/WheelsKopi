-- Bonus mekanik per jasa, mekanik di item sellout, potongan gaji, dan penanda
-- Daily Spend yang sudah dicatat ke Finance Store. Aman dijalankan berulang.
ALTER TABLE IF EXISTS services ADD COLUMN IF NOT EXISTS mechanic_bonus numeric(18,2) NOT NULL DEFAULT 0;
ALTER TABLE IF EXISTS sellout_items ADD COLUMN IF NOT EXISTS mechanic_id uuid;
ALTER TABLE IF EXISTS sellout_items ADD COLUMN IF NOT EXISTS mechanic_name text;
ALTER TABLE IF EXISTS sellout_items ADD COLUMN IF NOT EXISTS bonus numeric(18,2) NOT NULL DEFAULT 0;
-- Data lama = false, supaya revisi/hapusnya tidak mengurangi Finance Store.
ALTER TABLE IF EXISTS daily_spends ADD COLUMN IF NOT EXISTS finance_posted boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS salary_deductions (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid NOT NULL,
    user_name   text NOT NULL DEFAULT '',
    store_name  text NOT NULL DEFAULT '',
    deduct_date date NOT NULL,
    kind        text NOT NULL,
    amount      numeric(18,2) NOT NULL CHECK (amount > 0),
    note        text,
    created_by  uuid,
    created_at  timestamptz NOT NULL DEFAULT now()
);
