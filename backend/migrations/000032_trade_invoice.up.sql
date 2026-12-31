ALTER TABLE trades ADD COLUMN IF NOT EXISTS invoiced_at timestamptz;
