ALTER TABLE qb_bills
    ADD COLUMN IF NOT EXISTS qb_object_id TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_realm_id TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_total_tax NUMERIC(14, 2) NULL,
    ADD COLUMN IF NOT EXISTS qb_global_tax_calculation TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_sales_term_ref TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_vendor_addr_json JSONB NULL,
    ADD COLUMN IF NOT EXISTS qb_tax_detail_json JSONB NULL;

ALTER TABLE qb_bill_lines
    ADD COLUMN IF NOT EXISTS qb_line_object_id TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_realm_id TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_billable_status TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_linked_txn_id TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_linked_txn_type TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_linked_txn_line_id TEXT NULL;

UPDATE qb_bills
SET qb_object_id = qb_bill_id
WHERE qb_object_id IS NULL;

UPDATE qb_bill_lines
SET qb_line_object_id = split_part(qb_bill_line_id, ':', 2)
WHERE qb_line_object_id IS NULL
  AND qb_bill_line_id LIKE '%:%';

CREATE INDEX IF NOT EXISTS ix_qb_bills_env_realm
    ON qb_bills (qb_environment, qb_realm_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_qb_bills_env_realm_object_id
    ON qb_bills (qb_environment, qb_realm_id, qb_object_id)
    WHERE qb_environment IS NOT NULL
      AND qb_realm_id IS NOT NULL
      AND qb_object_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_qb_bill_lines_env_realm
    ON qb_bill_lines (qb_environment, qb_realm_id);

CREATE INDEX IF NOT EXISTS ix_qb_bill_lines_linked_po
    ON qb_bill_lines (qb_environment, qb_realm_id, qb_linked_txn_id, qb_linked_txn_line_id)
    WHERE qb_linked_txn_type = 'PurchaseOrder';
