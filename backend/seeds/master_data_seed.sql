-- Seed master data (Kategori, Merek & Tipe Ban, Master Ring) untuk SATU tenant.
-- Idempotent: aman dijalankan berulang kali.
--
-- Arsitektur: data tenant pusat disimpan di database pusat; data tenant cabang
-- disimpan di database cabang lalu disalin otomatis oleh branchsync ke database
-- pusat. Jangan men-seed tenant cabang langsung ke database pusat.
--
-- Database pusat:
--   psql -h 127.0.0.1 -p 5432 -U wheelskopi -d wheelskopi \
--     -v tenant_slug=pusat -f seeds/master_data_seed.sql
--
-- Database cabang:
--   psql -h 127.0.0.1 -p 5432 -U wheelskopi -d wheelskopi_branch_koko_wheels_zzx7f \
--     -v tenant_slug=koko-wheels-zzx7f -f seeds/master_data_seed.sql
--
-- Tanpa -v, default tenant_slug=pusat.

\if :{?tenant_slug}
\else
\set tenant_slug pusat
\endif

-- Kategori Others & Sorted
INSERT INTO product_categories (tenant_id, name, slug, kind, sort_order)
SELECT t.id, v.name, v.slug, v.kind, v.sort_order
FROM tenants t
CROSS JOIN (VALUES
  ('Velg', 'velg', 'Others', 0),
  ('Shock Absorber', 'shock-absorber', 'Others', 1),
  ('Per', 'per', 'Others', 2),
  ('Coilover', 'coilover', 'Others', 3),
  ('Cakram', 'cakram', 'Others', 4),
  ('Parfum', 'parfum', 'Sorted', 0),
  ('Centering Mur Roda', 'centering-mur-roda', 'Sorted', 1)
) AS v(name, slug, kind, sort_order)
WHERE t.slug = :'tenant_slug'
ON CONFLICT (tenant_id, slug) DO NOTHING;

-- Merek Ban
INSERT INTO product_brands (tenant_id, kind, name, sort_order)
SELECT t.id, 'Ban', v.name, v.sort_order
FROM tenants t
CROSS JOIN (VALUES
  ('Swallow', 0),
  ('FDR', 1),
  ('IRC', 2),
  ('Corsa', 3),
  ('Dunlop', 4)
) AS v(name, sort_order)
WHERE t.slug = :'tenant_slug'
ON CONFLICT (tenant_id, kind, name) DO NOTHING;

-- Tipe Ban (mengikuti merek + tenant)
INSERT INTO product_brand_types (brand_id, name, sort_order)
SELECT b.id, v.type_name, v.sort_order
FROM product_brands b
JOIN tenants t ON t.id = b.tenant_id
JOIN (VALUES
  ('Swallow', 'Tubeless', 0),
  ('Swallow', 'Tube Type', 1),
  ('FDR', 'Sport', 0),
  ('FDR', 'Touring', 1),
  ('IRC', 'NR88', 0),
  ('IRC', 'Fasti', 1),
  ('Corsa', 'Platinum', 0),
  ('Corsa', 'R26', 1),
  ('Dunlop', 'SP Sport', 0),
  ('Dunlop', 'LM705', 1)
) AS v(brand_name, type_name, sort_order)
  ON v.brand_name = b.name
WHERE b.kind = 'Ban' AND t.slug = :'tenant_slug'
ON CONFLICT (brand_id, name) DO NOTHING;

-- Master Ring
INSERT INTO product_rings (tenant_id, size, sort_order)
SELECT t.id, v.size, v.sort_order
FROM tenants t
CROSS JOIN (VALUES
  ('14', 0),
  ('15', 1),
  ('16', 2),
  ('17', 3),
  ('18', 4),
  ('19', 5),
  ('20', 6),
  ('21', 7),
  ('22', 8)
) AS v(size, sort_order)
WHERE t.slug = :'tenant_slug'
ON CONFLICT (tenant_id, size) DO NOTHING;

-- Verifikasi tenant target
SELECT t.slug,
       (SELECT COUNT(*) FROM product_categories c WHERE c.tenant_id = t.id) AS kategori,
       (SELECT COUNT(*) FROM product_brands b WHERE b.tenant_id = t.id) AS merek,
       (SELECT COUNT(*) FROM product_rings r WHERE r.tenant_id = t.id) AS ring
FROM tenants t
WHERE t.slug = :'tenant_slug';
