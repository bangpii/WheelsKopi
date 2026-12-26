-- Owner cabang (role "Owner <NAMA TOKO>") berakses penuh di tokonya sendiri.
-- Utility (atur izin) dan ubah data Store tetap khusus pusat. Aman dijalankan berulang.
CREATE OR REPLACE FUNCTION grant_branch_owner() RETURNS trigger AS $$
BEGIN
    IF NEW.name ~* '^owner\s' THEN
        INSERT INTO permissions (key, module, action, label) VALUES
        ('dashboard_view','dashboard','view','dashboard_view'),
        ('daily-ops_view','daily-ops','view','daily-ops_view'),
        ('report_view','report','view','report_view'),
        ('profit_view','profit','view','profit_view'),
        ('mekanik_view','mekanik','view','mekanik_view'),
        ('mekanik_edit','mekanik','edit','mekanik_edit'),
        ('receipt_view','receipt','view','receipt_view'),
        ('receipt_input','receipt','input','receipt_input'),
        ('invoice_view','invoice','view','invoice_view'),
        ('invoice_input','invoice','input','invoice_input'),
        ('movement_view','movement','view','movement_view'),
        ('movement_input','movement','input','movement_input'),
        ('movement_delete','movement','delete','movement_delete'),
        ('daily-spend-global_view','daily-spend-global','view','daily-spend-global_view'),
        ('daily-spend-global_edit','daily-spend-global','edit','daily-spend-global_edit'),
        ('daily-spend-global_delete','daily-spend-global','delete','daily-spend-global_delete'),
        ('store_view','store','view','store_view'),
        ('product_view','product','view','product_view'),
        ('product_input','product','input','product_input'),
        ('product_edit','product','edit','product_edit'),
        ('product_delete','product','delete','product_delete'),
        ('supplier_view','supplier','view','supplier_view'),
        ('supplier_input','supplier','input','supplier_input'),
        ('supplier_edit','supplier','edit','supplier_edit'),
        ('supplier_delete','supplier','delete','supplier_delete'),
        ('user_view','user','view','user_view'),
        ('user_input','user','input','user_input'),
        ('user_edit','user','edit','user_edit'),
        ('user_delete','user','delete','user_delete'),
        ('payment_view','payment','view','payment_view'),
        ('payment_input','payment','input','payment_input'),
        ('payment_edit','payment','edit','payment_edit'),
        ('payment_delete','payment','delete','payment_delete'),
        ('service_view','service','view','service_view'),
        ('service_input','service','input','service_input'),
        ('service_edit','service','edit','service_edit'),
        ('service_delete','service','delete','service_delete'),
        ('library_view','library','view','library_view'),
        ('library_input','library','input','library_input'),
        ('library_edit','library','edit','library_edit'),
        ('library_delete','library','delete','library_delete'),
        ('community_view','community','view','community_view'),
        ('community_input','community','input','community_input'),
        ('community_edit','community','edit','community_edit'),
        ('community_delete','community','delete','community_delete'),
        ('customer_view','customer','view','customer_view'),
        ('customer_input','customer','input','customer_input'),
        ('customer_edit','customer','edit','customer_edit'),
        ('customer_delete','customer','delete','customer_delete'),
        ('discount_view','discount','view','discount_view'),
        ('discount_input','discount','input','discount_input'),
        ('discount_edit','discount','edit','discount_edit'),
        ('discount_delete','discount','delete','discount_delete'),
        ('distribusi_view','distribusi','view','distribusi_view'),
        ('distribusi_input','distribusi','input','distribusi_input'),
        ('distribusi_edit','distribusi','edit','distribusi_edit'),
        ('distribusi_delete','distribusi','delete','distribusi_delete'),
        ('purchase-order_view','purchase-order','view','purchase-order_view'),
        ('purchase-order_input','purchase-order','input','purchase-order_input'),
        ('purchase-order_edit','purchase-order','edit','purchase-order_edit'),
        ('purchase-order_delete','purchase-order','delete','purchase-order_delete'),
        ('sellout_view','sellout','view','sellout_view'),
        ('sellout_input','sellout','input','sellout_input'),
        ('sellout_edit','sellout','edit','sellout_edit'),
        ('sellout_delete','sellout','delete','sellout_delete'),
        ('daily-spend_view','daily-spend','view','daily-spend_view'),
        ('daily-spend_input','daily-spend','input','daily-spend_input'),
        ('daily-spend_edit','daily-spend','edit','daily-spend_edit'),
        ('daily-spend_delete','daily-spend','delete','daily-spend_delete'),
        ('gaji_view','gaji','view','gaji_view'),
        ('gaji_input','gaji','input','gaji_input'),
        ('gaji_edit','gaji','edit','gaji_edit'),
        ('gaji_delete','gaji','delete','gaji_delete'),
        ('finance-store_view','finance-store','view','finance-store_view'),
        ('finance-store_input','finance-store','input','finance-store_input'),
        ('finance-store_edit','finance-store','edit','finance-store_edit'),
        ('finance-store_delete','finance-store','delete','finance-store_delete'),
        ('sales-order_view','sales-order','view','sales-order_view'),
        ('sales-order_input','sales-order','input','sales-order_input'),
        ('sales-order_edit','sales-order','edit','sales-order_edit'),
        ('sales-order_delete','sales-order','delete','sales-order_delete'),
        ('sellout-global_view','sellout-global','view','sellout-global_view'),
        ('sellout-global_input','sellout-global','input','sellout-global_input'),
        ('sellout-global_edit','sellout-global','edit','sellout-global_edit'),
        ('sellout-global_delete','sellout-global','delete','sellout-global_delete'),
        ('trade-sellout_view','trade-sellout','view','trade-sellout_view'),
        ('trade-sellout_input','trade-sellout','input','trade-sellout_input'),
        ('trade-sellout_edit','trade-sellout','edit','trade-sellout_edit'),
        ('trade-sellout_delete','trade-sellout','delete','trade-sellout_delete')
        ON CONFLICT (key) DO NOTHING;

        INSERT INTO role_permissions (role_id, permission_id)
        SELECT NEW.id, p.id FROM permissions p
        WHERE p.module <> 'utility' AND p.key !~ '^store_(input|edit|delete)$'
        ON CONFLICT DO NOTHING;
    END IF;
    RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_roles_branch_owner ON roles;
CREATE TRIGGER trg_roles_branch_owner AFTER INSERT OR UPDATE ON roles
    FOR EACH ROW EXECUTE FUNCTION grant_branch_owner();

-- Role owner cabang yang sudah ada.
UPDATE roles SET updated_at = now() WHERE name ~* '^owner\s';
