CREATE TABLE suppliers (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       uuid REFERENCES tenants(id) ON DELETE SET NULL,
    type            text NOT NULL DEFAULT 'Badan Usaha' CHECK (type IN ('Perorangan', 'Badan Usaha')),
    name            text NOT NULL,
    contact_person  text,
    email           text,
    primary_phone   text,
    phone           text,
    document_file   text,
    status          text NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Tidak Aktif')),
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_suppliers_tenant ON suppliers(tenant_id);

CREATE TABLE payments (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   uuid REFERENCES tenants(id) ON DELETE SET NULL,
    name        text NOT NULL,
    status      text NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Tidak Aktif')),
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_payments_tenant ON payments(tenant_id);

CREATE TABLE product_categories (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   uuid REFERENCES tenants(id) ON DELETE SET NULL,
    parent_id   uuid REFERENCES product_categories(id) ON DELETE SET NULL,
    name        text NOT NULL,
    slug        text NOT NULL,
    kind        text NOT NULL DEFAULT 'Others' CHECK (kind IN ('Ban', 'Others', 'Sorted')),
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, slug)
);

CREATE INDEX idx_product_categories_parent ON product_categories(parent_id);

CREATE TABLE products (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         uuid REFERENCES tenants(id) ON DELETE SET NULL,
    category_id       uuid REFERENCES product_categories(id) ON DELETE SET NULL,
    supplier_id       uuid REFERENCES suppliers(id) ON DELETE SET NULL,
    sku               text UNIQUE,
    kind              text NOT NULL DEFAULT 'Others' CHECK (kind IN ('Ban', 'Others', 'Sorted')),
    name              text NOT NULL,
    sub_category      text,
    size              text,
    ring              text,
    item_code         text,
    brand             text,
    capital_price     numeric(18,2) NOT NULL DEFAULT 0,
    store_capital     numeric(18,2) NOT NULL DEFAULT 0,
    standard_price    numeric(18,2) NOT NULL DEFAULT 0,
    store_billing     numeric(18,2) NOT NULL DEFAULT 0,
    image             text,
    notes             text,
    keterangan        text,
    status            text NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Tidak Aktif')),
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_products_tenant ON products(tenant_id);
CREATE INDEX idx_products_category ON products(category_id);
CREATE INDEX idx_products_supplier ON products(supplier_id);

CREATE TABLE product_tire_details (
    product_id      uuid PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
    tire_brand      text,
    tire_type       text,
    tread_size      text,
    height_size     text,
    store_billing   numeric(18,2) NOT NULL DEFAULT 0
);

CREATE TABLE product_wheel_details (
    product_id  uuid PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
    brand       text,
    wheel_type  text,
    wide        text,
    hole        text,
    et          text,
    colour      text,
    nobes       text,
    item_code   text
);

CREATE TABLE inventory_stocks (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   uuid REFERENCES tenants(id) ON DELETE SET NULL,
    store_id    uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    product_id  uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    qty         integer NOT NULL DEFAULT 0,
    min_stock   integer NOT NULL DEFAULT 0,
    sold        integer NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (store_id, product_id)
);

CREATE INDEX idx_inventory_stocks_product ON inventory_stocks(product_id);

CREATE TABLE stock_movements (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     uuid REFERENCES tenants(id) ON DELETE SET NULL,
    store_id      uuid REFERENCES stores(id) ON DELETE SET NULL,
    product_id    uuid REFERENCES products(id) ON DELETE SET NULL,
    type          text NOT NULL CHECK (type IN ('Masuk', 'Keluar', 'Penyesuaian')),
    qty           integer NOT NULL DEFAULT 0,
    qty_before    integer NOT NULL DEFAULT 0,
    qty_after     integer NOT NULL DEFAULT 0,
    reference     text,
    user_id       uuid REFERENCES users(id) ON DELETE SET NULL,
    notes         text,
    created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_stock_movements_product ON stock_movements(product_id);
CREATE INDEX idx_stock_movements_store ON stock_movements(store_id);

CREATE TABLE services (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     uuid REFERENCES tenants(id) ON DELETE SET NULL,
    name          text NOT NULL,
    service_value numeric(18,2) NOT NULL DEFAULT 0,
    status        text NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Tidak Aktif')),
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_services_tenant ON services(tenant_id);

CREATE TABLE library_cars (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   uuid REFERENCES tenants(id) ON DELETE SET NULL,
    brand       text NOT NULL,
    model       text NOT NULL,
    pcd         text,
    cb          text,
    et          text,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_library_cars_tenant ON library_cars(tenant_id);

CREATE TABLE library_car_sizes (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    car_id      uuid NOT NULL REFERENCES library_cars(id) ON DELETE CASCADE,
    kind        text NOT NULL CHECK (kind IN ('tire', 'wheel')),
    size        text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_library_car_sizes_car ON library_car_sizes(car_id);

CREATE TABLE communities (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   uuid REFERENCES tenants(id) ON DELETE SET NULL,
    name        text NOT NULL,
    leader      text,
    status      text NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Tidak Aktif')),
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_communities_tenant ON communities(tenant_id);

CREATE TABLE customer_types (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   uuid REFERENCES tenants(id) ON DELETE SET NULL,
    name        text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, name)
);

CREATE TABLE customers (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         uuid REFERENCES tenants(id) ON DELETE SET NULL,
    customer_type_id  uuid REFERENCES customer_types(id) ON DELETE SET NULL,
    community_id      uuid REFERENCES communities(id) ON DELETE SET NULL,
    name              text NOT NULL,
    phone             text,
    email             text,
    address           text,
    city              text,
    status            text NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Tidak Aktif')),
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_customers_tenant ON customers(tenant_id);
CREATE INDEX idx_customers_type ON customers(customer_type_id);

CREATE TABLE discounts (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id        uuid REFERENCES tenants(id) ON DELETE SET NULL,
    store_id         uuid REFERENCES stores(id) ON DELETE SET NULL,
    code             text NOT NULL,
    discount_type    text NOT NULL DEFAULT 'Discount' CHECK (discount_type IN ('Discount', 'Voucher')),
    discount_percent numeric(5,2) NOT NULL DEFAULT 0,
    max_cut          numeric(18,2) NOT NULL DEFAULT 0,
    usage_limit      integer NOT NULL DEFAULT 0,
    used_count       integer NOT NULL DEFAULT 0,
    from_date        date,
    to_date          date,
    status           text NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Tidak Aktif')),
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_discounts_store ON discounts(store_id);

CREATE TABLE spend_categories (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   uuid REFERENCES tenants(id) ON DELETE SET NULL,
    name        text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, name)
);

CREATE TRIGGER trg_suppliers_updated_at BEFORE UPDATE ON suppliers FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_payments_updated_at BEFORE UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_product_categories_updated_at BEFORE UPDATE ON product_categories FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_products_updated_at BEFORE UPDATE ON products FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_inventory_stocks_updated_at BEFORE UPDATE ON inventory_stocks FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_services_updated_at BEFORE UPDATE ON services FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_library_cars_updated_at BEFORE UPDATE ON library_cars FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_communities_updated_at BEFORE UPDATE ON communities FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_customers_updated_at BEFORE UPDATE ON customers FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_discounts_updated_at BEFORE UPDATE ON discounts FOR EACH ROW EXECUTE FUNCTION set_updated_at();
