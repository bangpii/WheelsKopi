-- Batas percobaan login, blokir akun, dan OTP Administrator/Owner. Hanya dipakai di pusat.
CREATE TABLE IF NOT EXISTS login_guards (
    user_id         uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    fail_count      int NOT NULL DEFAULT 0,
    stage           int NOT NULL DEFAULT 0,
    blocked_until   timestamptz,
    locked_at       timestamptz,
    otp_required    boolean NOT NULL DEFAULT false,
    otp_sent_at     timestamptz,
    otp_window_at   timestamptz,
    otp_sends       int NOT NULL DEFAULT 0
);
