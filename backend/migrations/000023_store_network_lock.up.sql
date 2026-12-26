CREATE TABLE IF NOT EXISTS store_network_locks (
    store_id   uuid PRIMARY KEY REFERENCES stores(id) ON DELETE CASCADE,
    ips        text[] NOT NULL DEFAULT '{}',
    active     boolean NOT NULL DEFAULT false,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS store_lock_roles (
    role_id uuid PRIMARY KEY REFERENCES roles(id) ON DELETE CASCADE
);
