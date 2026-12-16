\if :{?tenant_slug}
\else
\set tenant_slug pusat
\endif

SELECT t.slug,
       (SELECT COUNT(*) FROM product_categories c WHERE c.tenant_id = t.id) AS kategori,
       (SELECT COUNT(*) FROM product_brands b WHERE b.tenant_id = t.id) AS merek,
       (SELECT COUNT(*) FROM product_rings r WHERE r.tenant_id = t.id) AS ring
FROM tenants t
WHERE t.slug = :'tenant_slug';
