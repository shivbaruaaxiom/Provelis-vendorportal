CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS qb_bills (
    qb_bill_id TEXT PRIMARY KEY,
    vendor_id UUID NOT NULL REFERENCES vendors(vendor_id),
    doc_number TEXT NULL,
    qb_vendor_ref TEXT NULL,
    txn_date DATE NULL,
    due_date DATE NULL,
    currency_code CHAR(3) NOT NULL DEFAULT 'USD',
    total_amount NUMERIC(14, 2) NULL,
    balance_amount NUMERIC(14, 2) NULL,
    private_note TEXT NULL,
    memo TEXT NULL,
    qb_sync_token TEXT NULL,
    qb_created_at TIMESTAMPTZ NULL,
    qb_last_updated_at TIMESTAMPTZ NULL,
    synced_at TIMESTAMPTZ NULL,
    raw_payload_json TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_qb_bills_vendor_id_txn_date
    ON qb_bills (vendor_id, txn_date DESC);

CREATE TABLE IF NOT EXISTS qb_bill_payments (
    qb_bill_payment_id TEXT PRIMARY KEY,
    vendor_id UUID NULL REFERENCES vendors(vendor_id),
    qb_vendor_ref TEXT NULL,
    txn_date DATE NULL,
    currency_code CHAR(3) NOT NULL DEFAULT 'USD',
    total_amount NUMERIC(14, 2) NULL,
    private_note TEXT NULL,
    pay_type TEXT NULL,
    check_num TEXT NULL,
    payment_ref_num TEXT NULL,
    qb_sync_token TEXT NULL,
    qb_created_at TIMESTAMPTZ NULL,
    qb_last_updated_at TIMESTAMPTZ NULL,
    synced_at TIMESTAMPTZ NULL,
    raw_payload_json TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_qb_bill_payments_vendor_id_txn_date
    ON qb_bill_payments (vendor_id, txn_date DESC);

CREATE TABLE IF NOT EXISTS qb_bill_payment_links (
    link_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    qb_bill_payment_id TEXT NOT NULL REFERENCES qb_bill_payments(qb_bill_payment_id) ON DELETE CASCADE,
    qb_bill_id TEXT NULL,
    linked_txn_id TEXT NOT NULL,
    linked_txn_type TEXT NULL,
    linked_txn_line_id TEXT NULL,
    linked_amount NUMERIC(14, 2) NULL,
    detail_json TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_qb_bill_payment_links_payment_txn
        UNIQUE (qb_bill_payment_id, linked_txn_id, linked_txn_type)
);

CREATE INDEX IF NOT EXISTS ix_qb_bill_payment_links_bill_id
    ON qb_bill_payment_links (qb_bill_id);
