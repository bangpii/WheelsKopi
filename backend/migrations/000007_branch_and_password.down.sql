DROP TRIGGER IF EXISTS trg_branch_databases_updated_at ON branch_databases;
DROP TABLE IF EXISTS branch_databases;

DELETE FROM otp_codes WHERE purpose = 'daily_ops_unlock';

ALTER TABLE otp_codes
    DROP CONSTRAINT IF EXISTS otp_codes_purpose_check;

ALTER TABLE otp_codes
    ADD CONSTRAINT otp_codes_purpose_check
    CHECK (purpose IN ('login', 'reset_password', 'verify_email'));

ALTER TABLE users
    DROP COLUMN IF EXISTS password_encrypted;
