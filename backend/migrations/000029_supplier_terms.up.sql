-- Ketentuan supplier (kategori, diskon, tenor bayar) disimpan di kolom meta.
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS meta jsonb;
