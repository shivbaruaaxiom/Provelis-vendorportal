CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS vendor_invoice_lines (
    invoice_line_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id UUID NOT NULL REFERENCES vendor_invoices(invoice_id) ON DELETE CASCADE,
    qb_po_line_id TEXT NULL REFERENCES qb_po_lines(qb_po_line_id),
    worker_id UUID NULL REFERENCES workers(worker_id),
    external_worker_id TEXT NULL,
    candidate_name_snapshot TEXT NULL,
    week_start DATE NULL,
    week_end DATE NULL,
    hours_billed NUMERIC(10, 2) NOT NULL,
    pay_rate NUMERIC(12, 4) NOT NULL,
    line_amount NUMERIC(14, 2) NOT NULL,
    match_status match_status NOT NULL DEFAULT 'MATCHED',
    match_reason_code TEXT NULL,
    notes TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_vendor_invoice_lines_invoice_po_line
        UNIQUE (invoice_id, qb_po_line_id),
    CONSTRAINT vendor_invoice_lines_hours_billed_check
        CHECK (hours_billed >= 0),
    CONSTRAINT vendor_invoice_lines_pay_rate_check
        CHECK (pay_rate >= 0),
    CONSTRAINT vendor_invoice_lines_line_amount_check
        CHECK (line_amount >= 0)
);

CREATE INDEX IF NOT EXISTS ix_vendor_invoice_lines_invoice_id
    ON vendor_invoice_lines (invoice_id);

CREATE INDEX IF NOT EXISTS ix_vendor_invoice_lines_qb_po_line_id
    ON vendor_invoice_lines (qb_po_line_id);

CREATE INDEX IF NOT EXISTS ix_vendor_invoice_lines_match_status
    ON vendor_invoice_lines (match_status);

CREATE INDEX IF NOT EXISTS ix_vendor_invoice_lines_worker_week
    ON vendor_invoice_lines (worker_id, week_start, week_end);
