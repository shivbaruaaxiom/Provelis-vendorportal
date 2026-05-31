ALTER TABLE qb_purchase_orders
    ADD COLUMN IF NOT EXISTS qb_environment TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_realm_id TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_object_id TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_total_tax NUMERIC(14, 2) NULL,
    ADD COLUMN IF NOT EXISTS qb_global_tax_calculation TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_email_status TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_po_email TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_ap_account_ref TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_ap_account_name TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_tax_detail_json TEXT NULL;

ALTER TABLE qb_po_lines
    ADD COLUMN IF NOT EXISTS qb_environment TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_realm_id TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_line_object_id TEXT NULL;

UPDATE qb_purchase_orders
SET qb_object_id = qb_po_id
WHERE qb_object_id IS NULL;

UPDATE qb_po_lines
SET qb_line_object_id = split_part(qb_po_line_id, ':', 2)
WHERE qb_line_object_id IS NULL
  AND qb_po_line_id LIKE '%:%';

ALTER TABLE qb_purchase_orders
    DROP CONSTRAINT IF EXISTS qb_purchase_orders_po_number_key;

DROP INDEX IF EXISTS uq_qb_purchase_orders_env_realm_po_id;

CREATE UNIQUE INDEX IF NOT EXISTS uq_qb_purchase_orders_env_realm_po_id
    ON qb_purchase_orders (qb_environment, qb_realm_id, qb_object_id)
    WHERE qb_environment IS NOT NULL
      AND qb_realm_id IS NOT NULL
      AND qb_object_id IS NOT NULL;

DROP INDEX IF EXISTS uq_qb_po_lines_env_realm_line_id;

CREATE INDEX IF NOT EXISTS ix_qb_purchase_orders_env_realm
    ON qb_purchase_orders (qb_environment, qb_realm_id);

CREATE INDEX IF NOT EXISTS ix_qb_purchase_orders_env_realm_po_number
    ON qb_purchase_orders (qb_environment, qb_realm_id, po_number);

CREATE UNIQUE INDEX IF NOT EXISTS uq_qb_po_lines_env_realm_line_id
    ON qb_po_lines (qb_environment, qb_realm_id, qb_po_id, qb_line_object_id)
    WHERE qb_environment IS NOT NULL
      AND qb_realm_id IS NOT NULL
      AND qb_po_id IS NOT NULL
      AND qb_line_object_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_qb_po_lines_env_realm
    ON qb_po_lines (qb_environment, qb_realm_id);
