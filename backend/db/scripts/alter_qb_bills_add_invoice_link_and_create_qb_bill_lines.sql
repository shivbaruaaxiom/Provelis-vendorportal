ALTER TABLE qb_bills
    ADD COLUMN IF NOT EXISTS currency_code CHAR(3) NOT NULL DEFAULT 'USD',
    ADD COLUMN IF NOT EXISTS invoice_id UUID NULL REFERENCES vendor_invoices(invoice_id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS qb_ap_account_ref TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_ap_account_name TEXT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_qb_bills_invoice_id
    ON qb_bills (invoice_id)
    WHERE invoice_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_qb_bills_invoice_id
    ON qb_bills (invoice_id);

CREATE TABLE IF NOT EXISTS qb_bill_lines (
    qb_bill_line_id TEXT PRIMARY KEY,
    qb_bill_id TEXT NOT NULL REFERENCES qb_bills(qb_bill_id) ON DELETE CASCADE,
    invoice_id UUID NULL REFERENCES vendor_invoices(invoice_id) ON DELETE SET NULL,
    invoice_line_id UUID NULL REFERENCES vendor_invoice_lines(invoice_line_id) ON DELETE SET NULL,
    qb_po_line_id TEXT NULL REFERENCES qb_po_lines(qb_po_line_id) ON DELETE SET NULL,
    vendor_id UUID NULL REFERENCES vendors(vendor_id) ON DELETE SET NULL,
    worker_id UUID NULL REFERENCES workers(worker_id) ON DELETE SET NULL,
    candidate_name_snapshot TEXT NULL,
    week_start DATE NULL,
    week_end DATE NULL,
    hours_billed NUMERIC(10, 2) NULL,
    pay_rate NUMERIC(12, 4) NULL,
    line_amount NUMERIC(14, 2) NULL,
    qb_line_num INTEGER NULL,
    qb_detail_type TEXT NULL,
    qb_item_ref TEXT NULL,
    qb_account_ref TEXT NULL,
    qb_tax_code_ref TEXT NULL,
    qb_description TEXT NULL,
    synced_at TIMESTAMPTZ NULL,
    raw_payload_json TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_qb_bill_lines_bill_id_line_num UNIQUE (qb_bill_id, qb_line_num)
);

CREATE INDEX IF NOT EXISTS ix_qb_bill_lines_qb_bill_id
    ON qb_bill_lines (qb_bill_id);

CREATE INDEX IF NOT EXISTS ix_qb_bill_lines_invoice_id
    ON qb_bill_lines (invoice_id);

CREATE INDEX IF NOT EXISTS ix_qb_bill_lines_invoice_line_id
    ON qb_bill_lines (invoice_line_id);

CREATE INDEX IF NOT EXISTS ix_qb_bill_lines_qb_po_line_id
    ON qb_bill_lines (qb_po_line_id);
