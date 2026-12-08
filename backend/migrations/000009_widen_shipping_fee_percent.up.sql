-- Untuk kategori Others, "Shipping Fee Persen" diisi sebagai nominal rupiah
-- per set (mis. 20.000) lalu dikali qty menjadi total ongkir. Nilai tersebut
-- tidak muat di numeric(5,2) (maks 999,99) sehingga UPDATE Purchase Order gagal
-- dan status PO tidak ikut berubah. Lebarkan agar sama dengan kolom nominal lain.
ALTER TABLE purchase_orders
    ALTER COLUMN shipping_fee_percent TYPE numeric(18,2);
