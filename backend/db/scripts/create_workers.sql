CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS workers (
    worker_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vendor_id UUID NULL REFERENCES vendors(vendor_id) ON DELETE CASCADE,

    external_worker_id TEXT NULL,
    first_name TEXT NULL,
    last_name TEXT NULL,
    display_name TEXT NOT NULL,

    default_pay_rate NUMERIC(14, 2) NULL,
    default_bill_rate NUMERIC(14, 2) NULL,
    currency_code CHAR(3) NOT NULL DEFAULT 'USD',

    qb_item_id TEXT NULL,
    qb_item_name TEXT NULL,
    qb_parent_item_name TEXT NULL,
    qb_expense_account_ref TEXT NULL,
    qb_income_account_ref TEXT NULL,
    qb_tax_code_ref TEXT NULL,
    qb_sync_token TEXT NULL,
    qb_active BOOLEAN NOT NULL DEFAULT TRUE,
    qb_created_at TIMESTAMPTZ NULL,
    qb_last_updated_at TIMESTAMPTZ NULL,

    notes TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_workers_qb_item_id UNIQUE (qb_item_id),
    CONSTRAINT workers_default_pay_rate_check
        CHECK (default_pay_rate IS NULL OR default_pay_rate >= 0),
    CONSTRAINT workers_default_bill_rate_check
        CHECK (default_bill_rate IS NULL OR default_bill_rate >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_workers_external_worker_id
    ON workers (external_worker_id)
    WHERE external_worker_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_workers_vendor_display_name
    ON workers (vendor_id, display_name);

CREATE INDEX IF NOT EXISTS ix_workers_vendor_qb_item_id
    ON workers (vendor_id, qb_item_id);
