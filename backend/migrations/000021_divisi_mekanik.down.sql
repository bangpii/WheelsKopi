UPDATE roles SET division = 'penjualan' WHERE division = 'mekanik';
ALTER TABLE roles DROP CONSTRAINT IF EXISTS roles_division_check;
ALTER TABLE roles ADD CONSTRAINT roles_division_check CHECK (division IN ('penjualan', 'backoffice'));
