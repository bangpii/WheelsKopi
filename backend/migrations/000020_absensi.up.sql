-- Absensi manual (Masuk / Izin / Sakit / Tidak Masuk). Aman dijalankan berulang.
CREATE TABLE IF NOT EXISTS attendances (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid NOT NULL,
    user_name  text NOT NULL DEFAULT '',
    store_name text NOT NULL DEFAULT '',
    work_date  date NOT NULL,
    status     text NOT NULL CHECK (status IN ('Masuk', 'Izin', 'Sakit', 'Tidak Masuk')),
    amount     numeric(18,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
    note       text,
    created_by uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, work_date)
);
