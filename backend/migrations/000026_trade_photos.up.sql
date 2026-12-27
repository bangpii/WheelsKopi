ALTER TABLE trades
    ADD COLUMN IF NOT EXISTS manual_bon text,
    ADD COLUMN IF NOT EXISTS photos jsonb NOT NULL DEFAULT '[]'::jsonb;
