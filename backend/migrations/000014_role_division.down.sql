DROP TRIGGER IF EXISTS trg_users_division ON users;
DROP TRIGGER IF EXISTS trg_roles_division ON roles;
DROP FUNCTION IF EXISTS set_user_division();
DROP FUNCTION IF EXISTS refresh_user_division();
ALTER TABLE users DROP COLUMN IF EXISTS division;
ALTER TABLE roles DROP COLUMN IF EXISTS division;
