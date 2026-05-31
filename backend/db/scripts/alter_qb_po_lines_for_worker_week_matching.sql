ALTER TABLE qb_po_lines
    ADD COLUMN IF NOT EXISTS external_worker_id TEXT NULL,
    ADD COLUMN IF NOT EXISTS work_order_id TEXT NULL;

CREATE INDEX IF NOT EXISTS ix_qb_po_lines_worker_week
    ON qb_po_lines (worker_id, week_start, week_end);

CREATE INDEX IF NOT EXISTS ix_qb_po_lines_vendor_status_week
    ON qb_po_lines (vendor_id, line_status, week_start, week_end);

CREATE INDEX IF NOT EXISTS ix_qb_po_lines_external_worker_id
    ON qb_po_lines (external_worker_id);
