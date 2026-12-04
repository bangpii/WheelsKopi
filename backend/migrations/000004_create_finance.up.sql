CREATE TABLE finance_store_sections (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id    uuid REFERENCES stores(id) ON DELETE SET NULL,
    closed_by   uuid REFERENCES users(id) ON DELETE SET NULL,
    created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE finance_store_days (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id    uuid REFERENCES tenants(id) ON DELETE SET NULL,
    section_id   uuid NOT NULL UNIQUE REFERENCES finance_store_sections(id) ON DELETE CASCADE,
    number       text NOT NULL UNIQUE,
    day_date     date NOT NULL,
    payments     numeric(18,2) NOT NULL DEFAULT 0,
    purchases    numeric(18,2) NOT NULL DEFAULT 0,
    sales        numeric(18,2) NOT NULL DEFAULT 0,
    spends       numeric(18,2) NOT NULL DEFAULT 0,
    adjustments  numeric(18,2) NOT NULL DEFAULT 0,
    remainder    numeric(18,2) NOT NULL DEFAULT 0,
    details      text,
    status       text NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Closed')),
    closed_at    timestamptz,
    closed_by    uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_finance_store_days_date ON finance_store_days(day_date);

CREATE TABLE finance_ledger_entries (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       uuid REFERENCES tenants(id) ON DELETE SET NULL,
    finance_day_id  uuid REFERENCES finance_store_days(id) ON DELETE CASCADE,
    store_id        uuid REFERENCES stores(id) ON DELETE SET NULL,
    type            text NOT NULL CHECK (type IN ('payment', 'purchase', 'sales', 'spend', 'adjustment')),
    ref             text,
    description     text,
    amount          numeric(18,2) NOT NULL DEFAULT 0,
    source          text,
    created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_finance_ledger_entries_day ON finance_ledger_entries(finance_day_id);
CREATE INDEX idx_finance_ledger_entries_store ON finance_ledger_entries(store_id);

CREATE TABLE finance_store_snapshots (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    finance_day_id uuid NOT NULL UNIQUE REFERENCES finance_store_days(id) ON DELETE CASCADE,
    payments     numeric(18,2) NOT NULL DEFAULT 0,
    purchases    numeric(18,2) NOT NULL DEFAULT 0,
    sales        numeric(18,2) NOT NULL DEFAULT 0,
    spends       numeric(18,2) NOT NULL DEFAULT 0,
    adjustments  numeric(18,2) NOT NULL DEFAULT 0,
    remainder    numeric(18,2) NOT NULL DEFAULT 0,
    ledger       jsonb,
    closed_at    timestamptz,
    closed_by    uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_finance_store_days_updated_at BEFORE UPDATE ON finance_store_days FOR EACH ROW EXECUTE FUNCTION set_updated_at();
