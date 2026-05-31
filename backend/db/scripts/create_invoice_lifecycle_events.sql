CREATE TABLE IF NOT EXISTS invoice_lifecycle_events (
    event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id UUID NOT NULL REFERENCES vendor_invoices(invoice_id) ON DELETE CASCADE,
    event_type VARCHAR(80) NOT NULL,
    actor_type VARCHAR(32),
    event_at TIMESTAMPTZ NOT NULL,
    internal_title VARCHAR(255) NOT NULL,
    internal_detail TEXT,
    vendor_title VARCHAR(255),
    vendor_detail TEXT,
    metadata_json JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_invoice_lifecycle_events_invoice_id_event_at
    ON invoice_lifecycle_events (invoice_id, event_at);
