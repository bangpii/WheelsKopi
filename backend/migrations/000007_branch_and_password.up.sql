ALTER TABLE users
    ADD COLUMN IF NOT EXISTS password_encrypted text;

ALTER TABLE otp_codes
    DROP CONSTRAINT IF EXISTS otp_codes_purpose_check;

ALTER TABLE otp_codes
    ADD CONSTRAINT otp_codes_purpose_check
    CHECK (purpose IN ('login', 'reset_password', 'verify_email', 'daily_ops_unlock'));

CREATE TABLE IF NOT EXISTS branch_databases (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id        uuid REFERENCES tenants(id) ON DELETE CASCADE,
    store_id         uuid NOT NULL UNIQUE REFERENCES stores(id) ON DELETE CASCADE,
    database_name    text NOT NULL UNIQUE,
    database_mode    text NOT NULL DEFAULT 'schema' CHECK (database_mode IN ('schema', 'database')),
    status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'provisioning', 'active', 'failed')),
    last_error       text,
    provisioned_at   timestamptz,
    last_synced_at   timestamptz,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_branch_databases_tenant ON branch_databases(tenant_id);
CREATE INDEX IF NOT EXISTS idx_branch_databases_status ON branch_databases(status);

DROP TRIGGER IF EXISTS trg_branch_databases_updated_at ON branch_databases;
CREATE TRIGGER trg_branch_databases_updated_at BEFORE UPDATE ON branch_databases FOR EACH ROW EXECUTE FUNCTION set_updated_at();
