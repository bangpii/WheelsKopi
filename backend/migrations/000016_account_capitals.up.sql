-- Modal disetor per akun (diisi Owner di Report). Hanya pembanding, tidak dipakai
-- dalam perhitungan omzet, HPP, maupun untung/rugi. Aman dijalankan berulang.
CREATE TABLE IF NOT EXISTS account_capitals (
    tenant_key  TEXT          NOT NULL,
    store_name  TEXT          NOT NULL,
    account     TEXT          NOT NULL,
    amount      NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
    updated_at  TIMESTAMPTZ   NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_key, store_name, account)
);
