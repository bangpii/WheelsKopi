-- Tahap approval (Halaman Kerja) dihapus. Aman dijalankan berulang.
ALTER TABLE sellouts ALTER COLUMN status SET DEFAULT 'Siap Invoice';
UPDATE sellouts SET status = 'Siap Invoice', updated_at = now() WHERE status = 'Menunggu Approval';
