-- Divisi role ketiga: 'mekanik'. Aman dijalankan berulang.
ALTER TABLE roles DROP CONSTRAINT IF EXISTS roles_division_check;
ALTER TABLE roles ADD CONSTRAINT roles_division_check
    CHECK (division IN ('penjualan', 'backoffice', 'mekanik'));
