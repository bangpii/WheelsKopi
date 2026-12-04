CREATE TABLE sellout_sections (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id      uuid REFERENCES stores(id) ON DELETE SET NULL,
    customer_id   uuid REFERENCES customers(id) ON DELETE SET NULL,
    payment_id    uuid REFERENCES payments(id) ON DELETE SET NULL,
    discount_id   uuid REFERENCES discounts(id) ON DELETE SET NULL,
    mechanic_id   uuid REFERENCES users(id) ON DELETE SET NULL,
    vehicle_id    uuid REFERENCES library_cars(id) ON DELETE SET NULL,
    community_id  uuid REFERENCES communities(id) ON DELETE SET NULL,
    created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sellouts (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           uuid REFERENCES tenants(id) ON DELETE SET NULL,
    section_id          uuid NOT NULL UNIQUE REFERENCES sellout_sections(id) ON DELETE CASCADE,
    number              text NOT NULL UNIQUE,
    sellout_date        date NOT NULL,
    sellout_time        time,
    description         text,
    car_text            text,
    license_plate       text,
    subtotal            numeric(18,2) NOT NULL DEFAULT 0,
    discount_amount     numeric(18,2) NOT NULL DEFAULT 0,
    total               numeric(18,2) NOT NULL DEFAULT 0,
    status              text NOT NULL DEFAULT 'Menunggu Approval' CHECK (status IN ('Menunggu Approval', 'Siap Invoice', 'Sudah Invoice')),
    mechanic_status     text NOT NULL DEFAULT 'Menunggu' CHECK (mechanic_status IN ('Menunggu', 'Dikerjakan', 'Selesai')),
    mechanic_started_at timestamptz,
    mechanic_finished_at timestamptz,
    notes               text,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_sellouts_tenant ON sellouts(tenant_id);
CREATE INDEX idx_sellouts_date ON sellouts(sellout_date);

CREATE TABLE sellout_items (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    sellout_id  uuid NOT NULL REFERENCES sellouts(id) ON DELETE CASCADE,
    product_id  uuid REFERENCES products(id) ON DELETE SET NULL,
    name        text NOT NULL,
    qty         integer NOT NULL DEFAULT 0,
    price       numeric(18,2) NOT NULL DEFAULT 0,
    discount    numeric(18,2) NOT NULL DEFAULT 0,
    subtotal    numeric(18,2) NOT NULL DEFAULT 0
);

CREATE INDEX idx_sellout_items_sellout ON sellout_items(sellout_id);

CREATE TABLE sellout_services (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    sellout_id  uuid NOT NULL REFERENCES sellouts(id) ON DELETE CASCADE,
    service_id  uuid REFERENCES services(id) ON DELETE SET NULL,
    name        text NOT NULL,
    qty         integer NOT NULL DEFAULT 1,
    price       numeric(18,2) NOT NULL DEFAULT 0,
    subtotal    numeric(18,2) NOT NULL DEFAULT 0
);

CREATE INDEX idx_sellout_services_sellout ON sellout_services(sellout_id);

CREATE TABLE trade_in_sections (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id    uuid REFERENCES stores(id) ON DELETE SET NULL,
    customer_id uuid REFERENCES customers(id) ON DELETE SET NULL,
    created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE trades (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   uuid REFERENCES tenants(id) ON DELETE SET NULL,
    section_id  uuid NOT NULL UNIQUE REFERENCES trade_in_sections(id) ON DELETE CASCADE,
    bon_number  text NOT NULL UNIQUE,
    trade_date  date NOT NULL,
    product     text NOT NULL,
    price       numeric(18,2) NOT NULL DEFAULT 0,
    notes       text,
    status      text NOT NULL DEFAULT 'Available' CHECK (status IN ('Available', 'Sold')),
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_trades_date ON trades(trade_date);

CREATE TABLE sellout_trade_ins (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    sellout_id  uuid NOT NULL REFERENCES sellouts(id) ON DELETE CASCADE,
    trade_id    uuid REFERENCES trades(id) ON DELETE SET NULL,
    amount      numeric(18,2) NOT NULL DEFAULT 0
);

CREATE INDEX idx_sellout_trade_ins_sellout ON sellout_trade_ins(sellout_id);

CREATE TABLE discount_redemptions (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    discount_id   uuid NOT NULL REFERENCES discounts(id) ON DELETE CASCADE,
    sellout_id    uuid REFERENCES sellouts(id) ON DELETE SET NULL,
    customer_id   uuid REFERENCES customers(id) ON DELETE SET NULL,
    amount        numeric(18,2) NOT NULL DEFAULT 0,
    redeemed_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_discount_redemptions_discount ON discount_redemptions(discount_id);

CREATE TABLE invoices (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id      uuid REFERENCES tenants(id) ON DELETE SET NULL,
    sellout_id     uuid REFERENCES sellouts(id) ON DELETE SET NULL,
    number         text NOT NULL UNIQUE,
    invoice_date   date NOT NULL,
    due_date       date,
    subtotal       numeric(18,2) NOT NULL DEFAULT 0,
    discount       numeric(18,2) NOT NULL DEFAULT 0,
    total          numeric(18,2) NOT NULL DEFAULT 0,
    paid_amount    numeric(18,2) NOT NULL DEFAULT 0,
    status         text NOT NULL DEFAULT 'Proses' CHECK (status IN ('Proses', 'Lunas', 'Batal')),
    notes          text,
    created_by     uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_invoices_sellout ON invoices(sellout_id);
CREATE INDEX idx_invoices_date ON invoices(invoice_date);

CREATE TABLE invoice_lines (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id   uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    product_id   uuid REFERENCES products(id) ON DELETE SET NULL,
    service_id   uuid REFERENCES services(id) ON DELETE SET NULL,
    description  text NOT NULL,
    qty          integer NOT NULL DEFAULT 0,
    price        numeric(18,2) NOT NULL DEFAULT 0,
    subtotal     numeric(18,2) NOT NULL DEFAULT 0
);

CREATE INDEX idx_invoice_lines_invoice ON invoice_lines(invoice_id);

CREATE TABLE work_order_sections (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id    uuid REFERENCES stores(id) ON DELETE SET NULL,
    customer_id uuid REFERENCES customers(id) ON DELETE SET NULL,
    mechanic_id uuid REFERENCES users(id) ON DELETE SET NULL,
    vehicle_id  uuid REFERENCES library_cars(id) ON DELETE SET NULL,
    sellout_id  uuid REFERENCES sellouts(id) ON DELETE SET NULL,
    created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE work_orders (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id    uuid REFERENCES tenants(id) ON DELETE SET NULL,
    section_id   uuid NOT NULL UNIQUE REFERENCES work_order_sections(id) ON DELETE CASCADE,
    number       text NOT NULL UNIQUE,
    work_date    date NOT NULL,
    description  text,
    status       text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'On Going', 'Selesai')),
    started_at   timestamptz,
    finished_at  timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_work_orders_date ON work_orders(work_date);

CREATE TABLE movement_sections (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    source_store_id     uuid REFERENCES stores(id) ON DELETE SET NULL,
    destination_store_id uuid REFERENCES stores(id) ON DELETE SET NULL,
    created_by          uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE movements (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   uuid REFERENCES tenants(id) ON DELETE SET NULL,
    section_id  uuid NOT NULL UNIQUE REFERENCES movement_sections(id) ON DELETE CASCADE,
    number      text NOT NULL UNIQUE,
    movement_date date NOT NULL,
    notes       text,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_movements_date ON movements(movement_date);

CREATE TABLE movement_items (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    movement_id  uuid NOT NULL REFERENCES movements(id) ON DELETE CASCADE,
    product_id   uuid REFERENCES products(id) ON DELETE SET NULL,
    name         text NOT NULL,
    qty          integer NOT NULL DEFAULT 0
);

CREATE INDEX idx_movement_items_movement ON movement_items(movement_id);

CREATE TABLE daily_spend_sections (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id     uuid REFERENCES stores(id) ON DELETE SET NULL,
    category_id  uuid REFERENCES spend_categories(id) ON DELETE SET NULL,
    employee_id  uuid REFERENCES users(id) ON DELETE SET NULL,
    approved_by  uuid REFERENCES users(id) ON DELETE SET NULL,
    created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE daily_spends (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           uuid REFERENCES tenants(id) ON DELETE SET NULL,
    section_id          uuid NOT NULL UNIQUE REFERENCES daily_spend_sections(id) ON DELETE CASCADE,
    number              text NOT NULL UNIQUE,
    spend_date          date NOT NULL,
    description         text,
    amount              numeric(18,2) NOT NULL DEFAULT 0,
    spooring            numeric(18,2) NOT NULL DEFAULT 0,
    salary              numeric(18,2) NOT NULL DEFAULT 0,
    salary_period       text,
    salary_period_type  text CHECK (salary_period_type IN ('Mingguan', 'Bulanan')),
    total               numeric(18,2) NOT NULL DEFAULT 0,
    status              text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved')),
    proof               text,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_daily_spends_date ON daily_spends(spend_date);

CREATE TABLE purchase_order_sections (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id    uuid REFERENCES stores(id) ON DELETE SET NULL,
    supplier_id uuid REFERENCES suppliers(id) ON DELETE SET NULL,
    payment_id  uuid REFERENCES payments(id) ON DELETE SET NULL,
    created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE purchase_orders (
    id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id             uuid REFERENCES tenants(id) ON DELETE SET NULL,
    section_id            uuid NOT NULL UNIQUE REFERENCES purchase_order_sections(id) ON DELETE CASCADE,
    number                text NOT NULL UNIQUE,
    category              text NOT NULL DEFAULT 'Others' CHECK (category IN ('Ban', 'Others', 'Sorted')),
    channel               text NOT NULL DEFAULT 'Distributor' CHECK (channel IN ('Distributor', 'Store')),
    po_date               date NOT NULL,
    deliver_to            text,
    invoice_number        text,
    status                text NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Pending', 'Completed')),
    receipt_status        text NOT NULL DEFAULT 'Menunggu' CHECK (receipt_status IN ('Menunggu', 'Diterima')),
    raw_price_after_disc  numeric(18,2) NOT NULL DEFAULT 0,
    shipping_fee_percent  numeric(5,2) NOT NULL DEFAULT 0,
    additional_discount   numeric(18,2) NOT NULL DEFAULT 0,
    cashback_percent      numeric(5,2) NOT NULL DEFAULT 0,
    subtotal              numeric(18,2) NOT NULL DEFAULT 0,
    grand_total           numeric(18,2) NOT NULL DEFAULT 0,
    received              boolean NOT NULL DEFAULT false,
    notes                 text,
    created_at            timestamptz NOT NULL DEFAULT now(),
    updated_at            timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_purchase_orders_date ON purchase_orders(po_date);

CREATE TABLE purchase_order_items (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    purchase_order_id uuid NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    product_id        uuid REFERENCES products(id) ON DELETE SET NULL,
    name              text NOT NULL,
    qty               integer NOT NULL DEFAULT 0,
    price             numeric(18,2) NOT NULL DEFAULT 0,
    discount          numeric(18,2) NOT NULL DEFAULT 0,
    total_price       numeric(18,2) NOT NULL DEFAULT 0
);

CREATE INDEX idx_purchase_order_items_po ON purchase_order_items(purchase_order_id);

CREATE TABLE receipt_sections (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id          uuid REFERENCES stores(id) ON DELETE SET NULL,
    supplier_id       uuid REFERENCES suppliers(id) ON DELETE SET NULL,
    purchase_order_id uuid REFERENCES purchase_orders(id) ON DELETE SET NULL,
    received_by       uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE receipts (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         uuid REFERENCES tenants(id) ON DELETE SET NULL,
    section_id        uuid NOT NULL UNIQUE REFERENCES receipt_sections(id) ON DELETE CASCADE,
    number            text NOT NULL UNIQUE,
    po_number         text,
    receipt_date      date NOT NULL,
    status            text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Completed')),
    shipping_fee      numeric(18,2) NOT NULL DEFAULT 0,
    notes             text,
    sent_to_distribusi boolean NOT NULL DEFAULT false,
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_receipts_date ON receipts(receipt_date);

CREATE TABLE receipt_items (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    receipt_id  uuid NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
    product_id  uuid REFERENCES products(id) ON DELETE SET NULL,
    name        text NOT NULL,
    qty         integer NOT NULL DEFAULT 0,
    price       numeric(18,2) NOT NULL DEFAULT 0
);

CREATE INDEX idx_receipt_items_receipt ON receipt_items(receipt_id);

CREATE TABLE daily_ops_sections (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id    uuid REFERENCES stores(id) ON DELETE SET NULL,
    mechanic_id uuid REFERENCES users(id) ON DELETE SET NULL,
    sellout_id  uuid REFERENCES sellouts(id) ON DELETE SET NULL,
    created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE daily_ops_activities (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     uuid REFERENCES tenants(id) ON DELETE SET NULL,
    section_id    uuid NOT NULL REFERENCES daily_ops_sections(id) ON DELETE CASCADE,
    activity_date date NOT NULL,
    activity_time time,
    title         text NOT NULL,
    subtitle      text,
    status        text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'On Going', 'Selesai')),
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_daily_ops_activities_date ON daily_ops_activities(activity_date);
CREATE INDEX idx_daily_ops_activities_section ON daily_ops_activities(section_id);

CREATE TRIGGER trg_sellouts_updated_at BEFORE UPDATE ON sellouts FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_invoices_updated_at BEFORE UPDATE ON invoices FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_work_orders_updated_at BEFORE UPDATE ON work_orders FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_movements_updated_at BEFORE UPDATE ON movements FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_daily_spends_updated_at BEFORE UPDATE ON daily_spends FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_purchase_orders_updated_at BEFORE UPDATE ON purchase_orders FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_receipts_updated_at BEFORE UPDATE ON receipts FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_trades_updated_at BEFORE UPDATE ON trades FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_daily_ops_activities_updated_at BEFORE UPDATE ON daily_ops_activities FOR EACH ROW EXECUTE FUNCTION set_updated_at();
