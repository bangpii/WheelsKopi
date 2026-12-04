-- Seed file untuk mereset seluruh data di database wheelskopi
-- Jalankan manual: psql -h 127.0.0.1 -p 5432 -U wheelskopi -d wheelskopi -f seeds/reset_seed.sql

TRUNCATE TABLE
  audit_logs,
  communities,
  customer_types,
  customers,
  daily_ops_activities,
  daily_ops_sections,
  daily_spend_sections,
  daily_spends,
  discount_redemptions,
  discounts,
  document_sequences,
  finance_ledger_entries,
  finance_store_days,
  finance_store_sections,
  finance_store_snapshots,
  inventory_stocks,
  invoice_lines,
  invoices,
  library_car_sizes,
  library_cars,
  movement_items,
  movement_sections,
  movements,
  otp_codes,
  payments,
  permissions,
  product_categories,
  product_tire_details,
  product_wheel_details,
  products,
  purchase_order_items,
  purchase_order_sections,
  purchase_orders,
  receipt_items,
  receipt_sections,
  receipts,
  refresh_tokens,
  role_permissions,
  roles,
  sellout_items,
  sellout_sections,
  sellout_services,
  sellout_trade_ins,
  sellouts,
  services,
  spend_categories,
  stock_movements,
  stores,
  suppliers,
  tenants,
  trade_in_sections,
  trades,
  users,
  work_order_sections,
  work_orders
RESTART IDENTITY CASCADE;

-- Verifikasi tabel kosong
SELECT 'users' AS tabel, COUNT(*) AS baris FROM users
UNION ALL SELECT 'roles', COUNT(*) FROM roles
UNION ALL SELECT 'tenants', COUNT(*) FROM tenants
UNION ALL SELECT 'stores', COUNT(*) FROM stores
UNION ALL SELECT 'refresh_tokens', COUNT(*) FROM refresh_tokens;
