-- TASK-316 (specs/design.md 5.38, BR-06, DEC-177): part quantities with two decimals, the units of a
-- part, and the document line that each stock card belongs to. Whole numbers keep their value.
-- The migration fails, and changes nothing, when a part has another unit, or when a GR, GRC, GI or GIR
-- card exists: such a card cannot say which line it belongs to.

-- PostgreSQL refuses to change the type of a column that a trigger or a generated column uses.
DROP TRIGGER parts_catalog_stock_has_card ON parts_catalog;
ALTER TABLE stock_adjustment_items DROP COLUMN variance;

ALTER TABLE parts_catalog
  ALTER COLUMN stock_qty TYPE NUMERIC(10,2),
  ALTER COLUMN reorder_point TYPE NUMERIC(10,2),
  ADD CONSTRAINT parts_catalog_unit_check                            -- pcs and set: whole quantities only (guard)
    CHECK (unit IN ('pcs','set','L','mL','kg','g','m','cm','mm','m2','cm2'));
ALTER TABLE goods_receipt_items ALTER COLUMN qty TYPE NUMERIC(10,2);
ALTER TABLE gr_corrections ALTER COLUMN qty_change TYPE NUMERIC(10,2);
ALTER TABLE goods_issue_items ALTER COLUMN qty TYPE NUMERIC(10,2);
ALTER TABLE stock_adjustment_items
  ALTER COLUMN system_qty TYPE NUMERIC(10,2),
  ALTER COLUMN physical_qty TYPE NUMERIC(10,2);
ALTER TABLE stock_cards
  ALTER COLUMN qty_in TYPE NUMERIC(10,2),
  ALTER COLUMN qty_out TYPE NUMERIC(10,2),
  ALTER COLUMN balance_after TYPE NUMERIC(10,2);
ALTER TABLE spk_parts
  ALTER COLUMN planned_qty TYPE NUMERIC(10,2),
  ALTER COLUMN qty TYPE NUMERIC(10,2);

ALTER TABLE stock_adjustment_items
  ADD COLUMN variance NUMERIC(10,2) GENERATED ALWAYS AS (physical_qty - system_qty) STORED;
CREATE CONSTRAINT TRIGGER parts_catalog_stock_has_card               -- as in 0022
  AFTER INSERT OR UPDATE OF stock_qty, average_cost ON parts_catalog
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION refuse_stock_without_card();

ALTER TABLE stock_cards
  ADD COLUMN goods_receipt_item_id BIGINT REFERENCES goods_receipt_items(id) ON DELETE RESTRICT,   -- GR and GRC: the receipt line
  ADD COLUMN goods_issue_item_id BIGINT REFERENCES goods_issue_items(id) ON DELETE RESTRICT,       -- GI: its line; GIR: the line of the original issue
  ADD CONSTRAINT stock_cards_receipt_line_check
    CHECK ((transaction_type IN ('GR','GRC')) = (goods_receipt_item_id IS NOT NULL)),
  ADD CONSTRAINT stock_cards_issue_line_check
    CHECK ((transaction_type IN ('GI','GIR')) = (goods_issue_item_id IS NOT NULL));
CREATE INDEX ix_stock_cards_receipt_item ON stock_cards (goods_receipt_item_id) WHERE goods_receipt_item_id IS NOT NULL;
CREATE INDEX ix_stock_cards_issue_item ON stock_cards (goods_issue_item_id) WHERE goods_issue_item_id IS NOT NULL;
-- A line is received once and issued once; it may be corrected or returned many times.
CREATE UNIQUE INDEX ux_stock_cards_received_line ON stock_cards (goods_receipt_item_id) WHERE transaction_type = 'GR';
CREATE UNIQUE INDEX ux_stock_cards_issued_line ON stock_cards (goods_issue_item_id) WHERE transaction_type = 'GI';
