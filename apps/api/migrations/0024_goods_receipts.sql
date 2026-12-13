-- TASK-303 (specs/design.md 5.40, REQ-INV-004, REQ-INV-005, DEC-177, DEC-179): drafts of a Goods Receipt
-- with empty fields, the corrected invoice, the moment a stock sheet was approved, and a stock card that
-- can only name a receipt line of its own part. No row is changed.
-- The migration fails, and changes nothing, when a Posted receipt has no posted_at, when an Approved
-- stock sheet exists, or when a card names a receipt line of another part.

ALTER TABLE goods_receipts
  ADD COLUMN version INT NOT NULL DEFAULT 1,
  ALTER COLUMN vendor_id DROP NOT NULL,          -- a draft may miss both
  ALTER COLUMN invoice_number DROP NOT NULL,
  ADD CONSTRAINT goods_receipts_posted_check     -- parts of a cancelled SPK may have neither (TASK-313)
    CHECK (status = 'Draft' OR source_spk_id IS NOT NULL
      OR (vendor_id IS NOT NULL AND invoice_number IS NOT NULL)),
  ADD CONSTRAINT goods_receipts_posted_time_check
    CHECK (status = 'Draft' OR posted_at IS NOT NULL);

ALTER TABLE goods_receipt_items
  ALTER COLUMN qty DROP NOT NULL,
  ALTER COLUMN unit_price DROP NOT NULL,
  ADD CONSTRAINT goods_receipt_items_id_sku_key UNIQUE (id, sku);

ALTER TABLE gr_corrections ADD COLUMN invoice_file_url VARCHAR(500);   -- the corrected invoice

ALTER TABLE stock_adjustments
  ADD COLUMN approved_at TIMESTAMP,              -- compared with goods_receipts.posted_at
  ADD CONSTRAINT stock_adjustments_approved_at_check
    CHECK (status <> 'Approved' OR approved_at IS NOT NULL);

ALTER TABLE stock_cards
  ADD CONSTRAINT stock_cards_receipt_line_sku_fkey
    FOREIGN KEY (goods_receipt_item_id, sku) REFERENCES goods_receipt_items (id, sku) ON DELETE RESTRICT;
