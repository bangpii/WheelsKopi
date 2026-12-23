-- Divisi role: 'penjualan' atau 'backoffice'. Aman dijalankan berulang.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'roles' AND column_name = 'division'
    ) THEN
        ALTER TABLE roles ADD COLUMN division text NOT NULL DEFAULT 'penjualan'
            CHECK (division IN ('penjualan', 'backoffice'));

        -- Tebakan awal, hanya sekali. Bisa diubah lewat Kelola Role.
        UPDATE roles SET division = 'backoffice'
        WHERE name ILIKE '%gudang%' OR name ILIKE '%inventory%'
           OR name ILIKE '%backoffice%' OR name ILIKE '%back office%';
    END IF;
END $$;

ALTER TABLE users ADD COLUMN IF NOT EXISTS division text NOT NULL DEFAULT 'penjualan';

-- users.division selalu mengikuti divisi role-nya.
CREATE OR REPLACE FUNCTION set_user_division() RETURNS trigger AS $$
BEGIN
    NEW.division := COALESCE((SELECT division FROM roles WHERE id = NEW.role_id), 'penjualan');
    RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_users_division ON users;
CREATE TRIGGER trg_users_division BEFORE INSERT OR UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION set_user_division();

CREATE OR REPLACE FUNCTION refresh_user_division() RETURNS trigger AS $$
BEGIN
    UPDATE users SET division = NEW.division WHERE role_id = NEW.id;
    RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_roles_division ON roles;
CREATE TRIGGER trg_roles_division AFTER UPDATE OF division ON roles
    FOR EACH ROW EXECUTE FUNCTION refresh_user_division();

UPDATE users u SET division = r.division FROM roles r
WHERE r.id = u.role_id AND u.division IS DISTINCT FROM r.division;
