-- Kolom ini sudah ada di database pusat tetapi belum tercatat di migrasi,
-- sehingga schema cabang baru kehilangan kolom saat provisioning.
ALTER TABLE products ADD COLUMN IF NOT EXISTS bon_number text;
ALTER TABLE products ADD COLUMN IF NOT EXISTS meta jsonb;
