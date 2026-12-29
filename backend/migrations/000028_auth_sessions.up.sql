-- Sesi login untuk auto logout karena tidak ada aktivitas. Hanya dipakai di pusat.
CREATE TABLE IF NOT EXISTS auth_sessions (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id          uuid NOT NULL,
    last_activity_at timestamptz NOT NULL DEFAULT now(),
    revoked_at       timestamptz,
    revoked_reason   text NOT NULL DEFAULT '',
    created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions (user_id);
