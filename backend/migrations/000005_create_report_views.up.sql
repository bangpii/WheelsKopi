CREATE VIEW v_sales_orders AS
SELECT
    s.id,
    s.tenant_id,
    s.number,
    s.sellout_date,
    s.sellout_time,
    st.store_name,
    c.name AS customer_name,
    p.name AS payment_method,
    s.subtotal,
    s.discount_amount,
    s.total,
    s.status,
    s.mechanic_status,
    COALESCE(items.item_count, 0) AS item_count,
    s.created_at
FROM sellouts s
LEFT JOIN sellout_sections sec ON sec.id = s.section_id
LEFT JOIN stores st ON st.id = sec.store_id
LEFT JOIN customers c ON c.id = sec.customer_id
LEFT JOIN payments p ON p.id = sec.payment_id
LEFT JOIN (
    SELECT sellout_id, SUM(qty)::integer AS item_count
    FROM sellout_items
    GROUP BY sellout_id
) items ON items.sellout_id = s.id;

CREATE VIEW v_sellout_global AS
SELECT
    s.id,
    s.tenant_id,
    s.number,
    s.sellout_date,
    st.store_name,
    c.name AS customer_name,
    s.discount_amount,
    s.total AS grand_total,
    s.status,
    s.created_at
FROM sellouts s
LEFT JOIN sellout_sections sec ON sec.id = s.section_id
LEFT JOIN stores st ON st.id = sec.store_id
LEFT JOIN customers c ON c.id = sec.customer_id;

CREATE VIEW v_daily_spend_global AS
SELECT
    ds.id,
    ds.tenant_id,
    ds.number,
    ds.spend_date,
    st.store_name,
    sc.name AS category_name,
    ds.description,
    ds.amount,
    ds.spooring,
    ds.salary,
    ds.total,
    ds.status,
    ds.proof,
    ds.created_at
FROM daily_spends ds
LEFT JOIN daily_spend_sections sec ON sec.id = ds.section_id
LEFT JOIN stores st ON st.id = sec.store_id
LEFT JOIN spend_categories sc ON sc.id = sec.category_id;

CREATE VIEW v_report_sellout AS
SELECT
    s.id,
    s.tenant_id,
    s.sellout_date,
    st.store_name,
    c.name AS customer_name,
    s.number,
    COALESCE(items.qty, 0) AS total_qty,
    s.subtotal,
    s.discount_amount,
    s.total,
    s.status
FROM sellouts s
LEFT JOIN sellout_sections sec ON sec.id = s.section_id
LEFT JOIN stores st ON st.id = sec.store_id
LEFT JOIN customers c ON c.id = sec.customer_id
LEFT JOIN (
    SELECT sellout_id, SUM(qty)::integer AS qty
    FROM sellout_items
    GROUP BY sellout_id
) items ON items.sellout_id = s.id;

CREATE VIEW v_report_profit AS
SELECT
    si.id,
    s.tenant_id,
    s.sellout_date,
    st.store_name,
    pr.name AS product_name,
    pr.kind AS category,
    si.qty,
    si.subtotal AS revenue,
    (pr.capital_price * si.qty) AS cogs,
    (si.subtotal - (pr.capital_price * si.qty)) AS profit
FROM sellout_items si
JOIN sellouts s ON s.id = si.sellout_id
LEFT JOIN sellout_sections sec ON sec.id = s.section_id
LEFT JOIN stores st ON st.id = sec.store_id
LEFT JOIN products pr ON pr.id = si.product_id;

CREATE VIEW v_trade_sellout_report AS
SELECT
    t.id,
    t.tenant_id,
    t.trade_date,
    st.store_name,
    c.name AS customer_name,
    t.bon_number,
    t.product,
    t.price,
    t.status
FROM trades t
LEFT JOIN trade_in_sections sec ON sec.id = t.section_id
LEFT JOIN stores st ON st.id = sec.store_id
LEFT JOIN customers c ON c.id = sec.customer_id;

CREATE VIEW v_stock_levels AS
SELECT
    inv.id,
    inv.tenant_id,
    st.store_name,
    pr.name AS product_name,
    pr.sku,
    pr.kind AS category,
    inv.qty,
    inv.min_stock,
    inv.sold,
    (inv.qty <= inv.min_stock) AS needs_restock
FROM inventory_stocks inv
LEFT JOIN stores st ON st.id = inv.store_id
LEFT JOIN products pr ON pr.id = inv.product_id;
