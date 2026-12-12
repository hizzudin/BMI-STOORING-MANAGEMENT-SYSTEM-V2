-- TASK-301: the parts inventory of §9.8, the Part Purchase tables of §9.7, the references DEC-124 and
-- DEC-144 left open, and the second line of defence of BR-06 (specs/design.md 5.37, DEC-176).
-- The migration fails, and changes nothing, when a part line or a check item names a SKU that has no
-- catalog row. stock_lots and goods_issue_item_lots come with TASK-315.

-- NFR-15, DEC-110: the running parts of GR-, GRC-, GI-, SA- and OB-yymmddNNNN, never reset, never reused.
CREATE SEQUENCE gr_number_seq;
CREATE SEQUENCE grc_number_seq;
CREATE SEQUENCE gi_number_seq;
CREATE SEQUENCE sa_number_seq;
CREATE SEQUENCE ob_number_seq;

CREATE TABLE parts_catalog (                  -- SD, OL; parts only, never tyres
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP,
  deleted_at TIMESTAMP,
  sku VARCHAR(40) NOT NULL UNIQUE,            -- never reused: foreign keys refer to it (DEC-176, TX-18)
  part_name VARCHAR(150) NOT NULL,
  category VARCHAR(60),
  unit VARCHAR(10) NOT NULL DEFAULT 'pcs',    -- locked after the first movement
  brand VARCHAR(80),
  description TEXT,
  stock_qty INT NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),       -- written by the stock ledger only
  reorder_point INT NOT NULL DEFAULT 0,
  average_cost NUMERIC(14,4) NOT NULL DEFAULT 0,                 -- moving average, the stock ledger only
  rack_location VARCHAR(30),
  part_item_type_id BIGINT,                   -- reference added with part_item_types (TASK-501)
  last_movement_at TIMESTAMP,                 -- the last change of quantity (REQ-INV-012)
  is_active BOOLEAN NOT NULL DEFAULT true,    -- deactivate only when stock_qty = 0
  version INT NOT NULL DEFAULT 1
);

CREATE TABLE goods_receipts (                 -- SD; posted without approval (BR-12)
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP,
  deleted_at TIMESTAMP,
  gr_number VARCHAR(30) NOT NULL,             -- GR-yymmddNNNN
  po_number VARCHAR(40),
  vendor_id BIGINT NOT NULL REFERENCES vendors(id) ON DELETE RESTRICT,   -- the supplier (REQ-INV-014)
  source_spk_id BIGINT REFERENCES spks(id) ON DELETE RESTRICT,           -- parts bought for a cancelled SPK (REQ-SPK-008)
  invoice_number VARCHAR(60) NOT NULL,        -- invoice or delivery note
  received_date DATE NOT NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft','Posted')),
  created_by BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  posted_by BIGINT REFERENCES users(id) ON DELETE RESTRICT,
  posted_at TIMESTAMP,
  CHECK (status = 'Draft' OR posted_by IS NOT NULL)
);
-- §9.0: on a soft-deleted table a unique index ignores the deleted rows.
CREATE UNIQUE INDEX ux_goods_receipts_gr_number ON goods_receipts (gr_number) WHERE deleted_at IS NULL;
CREATE INDEX ix_goods_receipts_vendor ON goods_receipts (vendor_id);
CREATE INDEX ix_goods_receipts_source_spk ON goods_receipts (source_spk_id) WHERE source_spk_id IS NOT NULL;

CREATE TABLE goods_receipt_items (
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP,
  goods_receipt_id BIGINT NOT NULL REFERENCES goods_receipts(id) ON DELETE RESTRICT,
  sku VARCHAR(40) NOT NULL REFERENCES parts_catalog(sku) ON DELETE RESTRICT,
  qty INT NOT NULL CHECK (qty > 0),
  unit_price NUMERIC(14,4) NOT NULL CHECK (unit_price >= 0),
  expiry_date DATE,
  rack_location VARCHAR(30)
);   -- one receipt may hold the same SKU on two lines (DEC-176)
CREATE INDEX ix_goods_receipt_items_receipt ON goods_receipt_items (goods_receipt_id);
CREATE INDEX ix_goods_receipt_items_sku ON goods_receipt_items (sku);

CREATE TABLE gr_corrections (                 -- fixes a posted receipt line; no approval
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP,
  correction_number VARCHAR(30) NOT NULL UNIQUE,   -- GRC-yymmddNNNN
  goods_receipt_item_id BIGINT NOT NULL REFERENCES goods_receipt_items(id) ON DELETE RESTRICT,   -- the line, and so its receipt and SKU (DEC-176)
  qty_change INT NOT NULL DEFAULT 0,
  new_unit_price NUMERIC(14,4) CHECK (new_unit_price >= 0),
  reason TEXT NOT NULL CHECK (length(trim(reason)) > 0),
  posted_by BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  posted_at TIMESTAMP NOT NULL DEFAULT now(),
  CHECK (qty_change <> 0 OR new_unit_price IS NOT NULL)
);
CREATE INDEX ix_gr_corrections_receipt_item ON gr_corrections (goods_receipt_item_id);

CREATE TABLE goods_issues (                   -- Warehouse source only
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP,
  gi_number VARCHAR(30) NOT NULL UNIQUE,      -- GI-yymmddNNNN
  spk_id BIGINT NOT NULL REFERENCES spks(id) ON DELETE RESTRICT,                   -- guard (BR-01)
  assignment_id BIGINT NOT NULL REFERENCES spk_assignments(id) ON DELETE RESTRICT,
  vehicle_id BIGINT NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,           -- guard: equals the SPK vehicle (BR-02)
  issued_date DATE NOT NULL,
  issued_by BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reverses_gi_id BIGINT REFERENCES goods_issues(id) ON DELETE RESTRICT,            -- a reversal
  reversal_reason TEXT,
  reversal_verified_by BIGINT REFERENCES users(id) ON DELETE RESTRICT,             -- stock returns only after verification
  CHECK (reverses_gi_id IS NULL OR reversal_reason IS NOT NULL)
);
CREATE INDEX ix_goods_issues_spk ON goods_issues (spk_id);
CREATE INDEX ix_goods_issues_assignment ON goods_issues (assignment_id);
CREATE INDEX ix_goods_issues_vehicle ON goods_issues (vehicle_id);
CREATE INDEX ix_goods_issues_reverses ON goods_issues (reverses_gi_id) WHERE reverses_gi_id IS NOT NULL;

CREATE TABLE goods_issue_items (
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP,
  goods_issue_id BIGINT NOT NULL REFERENCES goods_issues(id) ON DELETE RESTRICT,
  sku VARCHAR(40) NOT NULL REFERENCES parts_catalog(sku) ON DELETE RESTRICT,       -- guard: on the SPK part list
  qty INT NOT NULL CHECK (qty > 0),
  unit_cost NUMERIC(14,4) NOT NULL            -- average cost at issue time
);
CREATE INDEX ix_goods_issue_items_issue ON goods_issue_items (goods_issue_id);
CREATE INDEX ix_goods_issue_items_sku ON goods_issue_items (sku);

CREATE TABLE stock_adjustments (              -- stock opname document, or the opening balance
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP,
  kind VARCHAR(8) NOT NULL DEFAULT 'Opname' CHECK (kind IN ('Opname','Opening')),   -- Opening: REQ-INV-013, Setup mode only
  sa_number VARCHAR(30) NOT NULL UNIQUE,      -- SA-yymmddNNNN; OB-yymmddNNNN when kind is Opening (DEC-111)
  adjustment_date DATE NOT NULL,
  rack_filter VARCHAR(30),
  status VARCHAR(16) NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft','Pending_Approval','Approved')),
  returned_reason TEXT,                       -- set by a reject; shown as Returned
  counted_by BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  approved_by BIGINT REFERENCES users(id) ON DELETE RESTRICT,
  self_approved BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE stock_adjustment_items (
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP,
  stock_adjustment_id BIGINT NOT NULL REFERENCES stock_adjustments(id) ON DELETE RESTRICT,
  sku VARCHAR(40) NOT NULL REFERENCES parts_catalog(sku) ON DELETE RESTRICT,
  system_qty INT NOT NULL,
  physical_qty INT NOT NULL CHECK (physical_qty >= 0),
  variance INT GENERATED ALWAYS AS (physical_qty - system_qty) STORED,
  reason_code reason_t,
  explanation TEXT,
  unit_cost NUMERIC(14,4) CHECK (unit_cost >= 0),   -- Opening only, and required there (DEC-176); guard
  rack_location VARCHAR(30),                  -- Opening only (REQ-INV-013)
  UNIQUE (stock_adjustment_id, sku),
  CHECK (unit_cost IS NOT NULL OR physical_qty = system_qty
      OR (reason_code IS NOT NULL AND length(trim(coalesce(explanation, ''))) > 0))
);
CREATE INDEX ix_stock_adjustment_items_sku ON stock_adjustment_items (sku);

CREATE TABLE stock_cards (                    -- AO ledger, the single source of truth of part stock (§8.3)
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP,
  sku VARCHAR(40) NOT NULL REFERENCES parts_catalog(sku) ON DELETE RESTRICT,
  transaction_type stock_tx_t NOT NULL,
  reference_doc_id VARCHAR(30) NOT NULL,      -- OB, GR, GRC, GI or SA number: no movement without a document (BR-06)
  spk_id BIGINT REFERENCES spks(id) ON DELETE RESTRICT,
  vehicle_id BIGINT REFERENCES vehicles(id) ON DELETE RESTRICT,   -- for GI and GIR
  qty_in INT NOT NULL DEFAULT 0 CHECK (qty_in >= 0),
  qty_out INT NOT NULL DEFAULT 0 CHECK (qty_out >= 0),
  balance_after INT NOT NULL CHECK (balance_after >= 0),
  unit_cost NUMERIC(14,4) NOT NULL CHECK (unit_cost >= 0),          -- cost of this movement (DEC-176)
  average_after NUMERIC(14,4) NOT NULL CHECK (average_after >= 0),  -- average cost of the SKU after it (DEC-176)
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  tx_at TIMESTAMP NOT NULL DEFAULT now(),
  CHECK (qty_in = 0 OR qty_out = 0)           -- both are 0 only when a correction or opening balance changes the cost alone
);
CREATE INDEX ix_stock_cards_sku ON stock_cards (sku, id DESC);
CREATE INDEX ix_stock_cards_spk ON stock_cards (spk_id) WHERE spk_id IS NOT NULL;
CREATE INDEX ix_stock_cards_vehicle ON stock_cards (vehicle_id) WHERE vehicle_id IS NOT NULL;
CREATE TRIGGER stock_cards_append_only BEFORE UPDATE OR DELETE ON stock_cards
  FOR EACH ROW EXECUTE FUNCTION refuse_change_of_append_only();

-- BR-06: checked at commit, so one document may write its cards and its parts in any order.
CREATE FUNCTION refuse_stock_without_card() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM parts_catalog p
    LEFT JOIN LATERAL (
      SELECT c.balance_after, c.average_after FROM stock_cards c
      WHERE c.sku = p.sku ORDER BY c.id DESC LIMIT 1
    ) last_card ON true
    WHERE p.sku = NEW.sku
      AND (p.stock_qty <> coalesce(last_card.balance_after, 0)
        OR p.average_cost <> coalesce(last_card.average_after, 0))
  ) THEN
    RAISE EXCEPTION 'The stock of % does not match its last stock card: stock changes only through a document (BR-06)', NEW.sku;
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER parts_catalog_stock_has_card
  AFTER INSERT OR UPDATE OF stock_qty, average_cost ON parts_catalog
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION refuse_stock_without_card();
CREATE CONSTRAINT TRIGGER stock_cards_match_stock
  AFTER INSERT ON stock_cards
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION refuse_stock_without_card();

CREATE TABLE spk_purchases (                  -- Part Purchase step header (REQ-PUR-004); never changes warehouse stock (BR-06)
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP,
  spk_id BIGINT NOT NULL REFERENCES spks(id) ON DELETE RESTRICT,
  assignment_id BIGINT NOT NULL REFERENCES spk_assignments(id) ON DELETE RESTRICT,
  vendor_id BIGINT REFERENCES vendors(id) ON DELETE RESTRICT,
  vendor_other VARCHAR(150),                  -- typed when the vendor is not in the master [A]
  receipt_number VARCHAR(60),
  receipt_date DATE NOT NULL,
  calculated_total NUMERIC(14,2) NOT NULL DEFAULT 0,
  nothing_bought_reason TEXT,                 -- set when the step is submitted with no lines
  bought_by BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  CHECK (vendor_id IS NOT NULL OR vendor_other IS NOT NULL OR nothing_bought_reason IS NOT NULL)
);
CREATE INDEX ix_spk_purchases_spk ON spk_purchases (spk_id);
CREATE INDEX ix_spk_purchases_assignment ON spk_purchases (assignment_id);
CREATE INDEX ix_spk_purchases_vendor ON spk_purchases (vendor_id) WHERE vendor_id IS NOT NULL;

CREATE TABLE spk_purchase_lines (             -- part from the catalog, typed quantity and price (REQ-PUR-002)
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP,
  purchase_id BIGINT NOT NULL REFERENCES spk_purchases(id) ON DELETE RESTRICT,
  spk_part_id BIGINT NOT NULL REFERENCES spk_parts(id) ON DELETE RESTRICT,   -- the planned line it buys (DEC-63)
  kind VARCHAR(5) NOT NULL DEFAULT 'Part' CHECK (kind IN ('Part','Tyre')),
  sku VARCHAR(40) REFERENCES parts_catalog(sku) ON DELETE RESTRICT,   -- copied from the planned line; NULL only for a Tyre line
  item_name VARCHAR(150) NOT NULL,            -- snapshot of the catalog name
  quantity NUMERIC(10,2) NOT NULL CHECK (quantity > 0),
  unit VARCHAR(10) NOT NULL DEFAULT 'pcs',
  unit_price NUMERIC(14,2) NOT NULL CHECK (unit_price >= 0),
  line_total NUMERIC(14,2) NOT NULL,          -- quantity x unit_price, shown live
  tyre_id BIGINT,                             -- reference added with tyres (TASK-501); a Tyre line creates a tyre (REQ-PUR-005)
  CHECK (kind = 'Part' OR tyre_id IS NOT NULL),
  CHECK (kind = 'Tyre' OR sku IS NOT NULL)
);
CREATE INDEX ix_spk_purchase_lines_purchase ON spk_purchase_lines (purchase_id);
CREATE INDEX ix_spk_purchase_lines_spk_part ON spk_purchase_lines (spk_part_id);
CREATE INDEX ix_spk_purchase_lines_sku ON spk_purchase_lines (sku) WHERE sku IS NOT NULL;

-- DEC-124, DEC-144: the references 0009 and 0014 left as plain columns.
ALTER TABLE spk_parts ADD CONSTRAINT fk_spk_parts_sku
  FOREIGN KEY (sku) REFERENCES parts_catalog(sku) ON DELETE RESTRICT;
ALTER TABLE spk_parts ADD CONSTRAINT fk_spk_parts_goods_issue_item
  FOREIGN KEY (goods_issue_item_id) REFERENCES goods_issue_items(id) ON DELETE RESTRICT;
ALTER TABLE spk_check_items ADD CONSTRAINT fk_spk_check_items_sku
  FOREIGN KEY (sku) REFERENCES parts_catalog(sku) ON DELETE RESTRICT;
CREATE INDEX ix_spk_parts_sku ON spk_parts (sku) WHERE sku IS NOT NULL;
CREATE INDEX ix_spk_parts_goods_issue_item ON spk_parts (goods_issue_item_id) WHERE goods_issue_item_id IS NOT NULL;
CREATE INDEX ix_spk_check_items_sku ON spk_check_items (sku) WHERE sku IS NOT NULL;
