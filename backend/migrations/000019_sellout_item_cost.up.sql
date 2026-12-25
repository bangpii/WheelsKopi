-- Modal per item dikunci saat transaksi. Aman dijalankan berulang.
ALTER TABLE sellout_items ADD COLUMN IF NOT EXISTS unit_cost numeric(18,2);

CREATE OR REPLACE FUNCTION set_sellout_item_cost() RETURNS trigger AS $$
BEGIN
  IF NEW.unit_cost IS NULL AND NEW.item_kind <> 'jasa' AND NEW.product_id IS NOT NULL THEN
    SELECT COALESCE(NULLIF(capital_price, 0), NULLIF(store_capital, 0)) INTO NEW.unit_cost
    FROM products WHERE id = NEW.product_id;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sellout_item_cost ON sellout_items;
CREATE TRIGGER trg_sellout_item_cost BEFORE INSERT ON sellout_items
  FOR EACH ROW EXECUTE FUNCTION set_sellout_item_cost();

-- Bon lama: dikunci dengan harga modal saat ini.
UPDATE sellout_items si SET unit_cost = COALESCE(NULLIF(p.capital_price, 0), NULLIF(p.store_capital, 0))
FROM products p
WHERE p.id = si.product_id AND si.unit_cost IS NULL AND si.item_kind <> 'jasa'
  AND COALESCE(NULLIF(p.capital_price, 0), NULLIF(p.store_capital, 0)) IS NOT NULL;
