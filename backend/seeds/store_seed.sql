-- Seed store data dari frontend (lib/master-data.ts) ke database
-- Jalankan: psql -h 127.0.0.1 -p 5432 -U wheelskopi -d wheelskopi -f seeds/store_seed.sql

-- Hapus data lama (idempotent)
DELETE FROM stores;
DELETE FROM tenants;

-- Insert tenant pusat
INSERT INTO tenants (id, slug, name, status) VALUES
  (gen_random_uuid(), 'pusat', 'Pusat', 'live'),
  (gen_random_uuid(), 'koko-wheels', 'Koko Wheels Cabang', 'live')
RETURNING id, slug, name;

-- Ambil tenant_id untuk digunakan di store (gunakan subquery)
-- Simpan tenant_id ke variabel lewat DO block
DO $$
DECLARE
  v_pusat_id uuid;
  v_koko_id uuid;
BEGIN
  SELECT id INTO v_pusat_id FROM tenants WHERE slug = 'pusat';
  SELECT id INTO v_koko_id FROM tenants WHERE slug = 'koko-wheels';

  -- Store STR-001: Koko Wheels (tenant koko-wheels)
  INSERT INTO stores (
    id, tenant_id, code, store_name, warehouse, province, city,
    kecamatan, kelurahan, address, location_type,
    primary_phone, secondary_phone, letter_file, logo_file,
    theme_color, website_status, status, created_at, updated_at
  ) VALUES (
    gen_random_uuid(), v_koko_id, 'WK-MDN-01', 'Koko Wheels', 'Gudang Medan',
    'Sumatera Utara', 'Medan', 'Medan Baru', 'Medan Baru', 'Jl. Gajah No. 1',
    'Dalam kota', '061-8455-100', '0812-6000-1001', 'Surat-Toko-Pusat.pdf',
    NULL, '#dc2626', 'live', 'ACTIVE', now(), now()
  );

  -- Store STR-002: Wheels Pusat (tenant pusat)
  INSERT INTO stores (
    id, tenant_id, code, store_name, warehouse, province, city,
    kecamatan, kelurahan, address, location_type,
    primary_phone, secondary_phone, letter_file, logo_file,
    theme_color, website_status, status, created_at, updated_at
  ) VALUES (
    gen_random_uuid(), v_pusat_id, 'WK-PST-02', 'Wheels Pusat', 'Gudang Pusat',
    'Sumatera Utara', 'Medan', 'Medan Barat', 'Medan Barat', 'Jl. Pahlawan No. 5',
    'Dalam kota', '061-8455-200', '0812-6000-1002', 'Surat-Toko-Wheels-Pusat.pdf',
    NULL, '#dc2626', 'live', 'ACTIVE', now(), now()
  );
END $$;

-- Verifikasi
SELECT s.id, s.code, s.store_name, s.status, s.theme_color, t.slug as tenant_slug
FROM stores s
JOIN tenants t ON s.tenant_id = t.id
ORDER BY s.created_at;
