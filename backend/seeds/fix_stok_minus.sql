-- Sekali jalan: ubah stok yang terlanjur minus menjadi 0.
-- Jalankan di database pusat dan di setiap database cabang.
-- (Cabang yang dipecah: jalankan di database <toko>_penjualan.)
BEGIN;

UPDATE inventory_stocks SET qty = 0, updated_at = now() WHERE qty < 0;

UPDATE products
SET meta = jsonb_set(meta, '{stok}', '0'::jsonb, true), updated_at = now()
WHERE COALESCE(NULLIF(meta->>'stok', '')::numeric, 0) < 0;

COMMIT;
