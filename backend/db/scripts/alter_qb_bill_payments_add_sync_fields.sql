CREATE EXTENSION IF NOT EXISTS pgcrypto;

ALTER TABLE qb_bill_payments
    ADD COLUMN IF NOT EXISTS vendor_id UUID NULL REFERENCES vendors(vendor_id),
    ADD COLUMN IF NOT EXISTS qb_vendor_ref TEXT NULL,
    ADD COLUMN IF NOT EXISTS txn_date DATE NULL,
    ADD COLUMN IF NOT EXISTS currency_code CHAR(3) NOT NULL DEFAULT 'USD',
    ADD COLUMN IF NOT EXISTS total_amount NUMERIC(14, 2) NULL,
    ADD COLUMN IF NOT EXISTS private_note TEXT NULL,
    ADD COLUMN IF NOT EXISTS pay_type TEXT NULL,
    ADD COLUMN IF NOT EXISTS check_num TEXT NULL,
    ADD COLUMN IF NOT EXISTS payment_ref_num TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_sync_token TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_environment TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_created_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS qb_last_updated_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS synced_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS raw_payload_json JSONB NULL,
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE qb_bill_payment_links
    ADD COLUMN IF NOT EXISTS link_id UUID NULL,
    ADD COLUMN IF NOT EXISTS qb_bill_id TEXT NULL,
    ADD COLUMN IF NOT EXISTS linked_txn_line_id TEXT NULL,
    ADD COLUMN IF NOT EXISTS linked_amount NUMERIC(14, 2) NULL,
    ADD COLUMN IF NOT EXISTS qb_environment TEXT NULL,
    ADD COLUMN IF NOT EXISTS detail_json JSONB NULL;

UPDATE qb_bill_payment_links
SET link_id = gen_random_uuid()
WHERE link_id IS NULL;

ALTER TABLE qb_bill_payment_links
    ALTER COLUMN link_id SET DEFAULT gen_random_uuid(),
    ALTER COLUMN link_id SET NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'qb_bill_payment_links'::regclass
          AND contype = 'p'
    ) THEN
        ALTER TABLE qb_bill_payment_links
            ADD CONSTRAINT qb_bill_payment_links_pkey PRIMARY KEY (link_id);
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION vendor_portal_safe_jsonb(value TEXT)
RETURNS JSONB
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
    IF value IS NULL OR btrim(value) = '' THEN
        RETURN NULL;
    END IF;

    RETURN value::jsonb;
EXCEPTION
    WHEN others THEN
        RETURN to_jsonb(value);
END;
$$;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_name = 'qb_bill_payments'
          AND column_name = 'raw_payload_json'
          AND data_type <> 'jsonb'
    ) THEN
        ALTER TABLE qb_bill_payments
            ALTER COLUMN raw_payload_json TYPE JSONB
            USING vendor_portal_safe_jsonb(raw_payload_json::TEXT);
    END IF;

    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_name = 'qb_bill_payment_links'
          AND column_name = 'detail_json'
          AND data_type <> 'jsonb'
    ) THEN
        ALTER TABLE qb_bill_payment_links
            ALTER COLUMN detail_json TYPE JSONB
            USING vendor_portal_safe_jsonb(detail_json::TEXT);
    END IF;
END;
$$;

DROP FUNCTION vendor_portal_safe_jsonb(TEXT);

UPDATE qb_bill_payments
SET currency_code = 'USD'
WHERE currency_code IS NULL OR btrim(currency_code) = '';

CREATE INDEX IF NOT EXISTS ix_qb_bill_payments_vendor_id_txn_date
    ON qb_bill_payments (vendor_id, txn_date DESC);

CREATE INDEX IF NOT EXISTS ix_qb_bill_payment_links_bill_id
    ON qb_bill_payment_links (qb_bill_id);
