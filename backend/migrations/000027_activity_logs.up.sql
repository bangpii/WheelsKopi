-- Log aktivitas cabang (halaman On Going Daily Ops). Hanya diisi di pusat.
CREATE TABLE IF NOT EXISTS activity_logs (
    id         bigserial PRIMARY KEY,
    created_at timestamptz NOT NULL DEFAULT now(),
    store_id   uuid NOT NULL,
    store_name text NOT NULL,
    user_id    uuid,
    user_name  text NOT NULL DEFAULT '',
    role_name  text NOT NULL DEFAULT '',
    action     text NOT NULL,
    module     text NOT NULL,
    title      text NOT NULL,
    ref        text NOT NULL DEFAULT '',
    changes    jsonb NOT NULL DEFAULT '[]'::jsonb,
    ip         text NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_activity_logs_time ON activity_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_logs_store ON activity_logs (store_id, id DESC);
