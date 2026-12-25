DROP TRIGGER IF EXISTS trg_sellout_item_cost ON sellout_items;
DROP FUNCTION IF EXISTS set_sellout_item_cost();
ALTER TABLE sellout_items DROP COLUMN IF EXISTS unit_cost;
