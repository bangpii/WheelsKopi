-- Cara bayar per barang (debit = TF, kredit = Cash). Aman dijalankan berulang.
ALTER TABLE sellout_items ADD COLUMN IF NOT EXISTS payment_kind text;
ALTER TABLE sellout_items ADD COLUMN IF NOT EXISTS payment_method text;
