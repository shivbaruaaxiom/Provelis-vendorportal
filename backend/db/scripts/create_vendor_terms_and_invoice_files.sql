CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_type
        WHERE typname = 'vendor_terms_source'
    ) THEN
        CREATE TYPE vendor_terms_source AS ENUM (
            'ADMIN',
            'AGREEMENT',
            'SOW',
            'QB_MIRROR',
            'MIGRATION',
            'OVERRIDE'
        );
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_type
        WHERE typname = 'vendor_billing_frequency'
    ) THEN
        CREATE TYPE vendor_billing_frequency AS ENUM (
            'WEEKLY',
            'MONTHLY',
            'TWICE_MONTHLY',
            'OTHER'
        );
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_type
        WHERE typname = 'vendor_payment_release_basis'
    ) THEN
        CREATE TYPE vendor_payment_release_basis AS ENUM (
            'RECEIPT_OF_INVOICE',
            'CORRESPONDING_CLIENT_PAYMENT',
            'MANUAL_RELEASE',
            'OTHER'
        );
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_type
        WHERE typname = 'vendor_partial_release_min_unit'
    ) THEN
        CREATE TYPE vendor_partial_release_min_unit AS ENUM (
            'WEEK',
            'INVOICE_LINE',
            'AMOUNT'
        );
    END IF;

END $$;

CREATE TABLE IF NOT EXISTS vendor_terms (
    vendor_terms_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vendor_id UUID NOT NULL REFERENCES vendors(vendor_id) ON DELETE CASCADE,

    agreement_reference TEXT NULL,
    sow_reference TEXT NULL,
    source vendor_terms_source NOT NULL DEFAULT 'ADMIN',

    effective_from DATE NOT NULL,
    effective_to DATE NULL,

    billing_frequency vendor_billing_frequency NOT NULL,
    invoice_calendar_rule TEXT NULL,
    work_week_start_day SMALLINT NULL,
    work_week_end_day SMALLINT NULL,

    payment_terms_days INTEGER NULL,
    payment_terms_text TEXT NULL,
    payment_release_basis vendor_payment_release_basis NOT NULL,
    contingent_on_client_payment BOOLEAN NOT NULL DEFAULT FALSE,

    payout_policy payout_policy NOT NULL DEFAULT 'ALL_OR_NOTHING',
    partial_release_min_unit vendor_partial_release_min_unit NULL,
    partial_release_min_amount NUMERIC(14, 2) NULL,

    currency_code CHAR(3) NULL,
    payment_method TEXT NULL,
    payment_notes TEXT NULL,

    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    created_by UUID NULL,
    updated_by UUID NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT vendor_terms_date_check
        CHECK (effective_to IS NULL OR effective_to >= effective_from),
    CONSTRAINT vendor_terms_payment_terms_days_check
        CHECK (payment_terms_days IS NULL OR payment_terms_days >= 0),
    CONSTRAINT vendor_terms_partial_amount_check
        CHECK (partial_release_min_amount IS NULL OR partial_release_min_amount > 0),
    CONSTRAINT vendor_terms_work_week_start_day_check
        CHECK (work_week_start_day IS NULL OR work_week_start_day BETWEEN 1 AND 7),
    CONSTRAINT vendor_terms_work_week_end_day_check
        CHECK (work_week_end_day IS NULL OR work_week_end_day BETWEEN 1 AND 7),
    CONSTRAINT vendor_terms_partial_policy_check
        CHECK (
            (payout_policy = 'ALL_OR_NOTHING' AND partial_release_min_unit IS NULL AND partial_release_min_amount IS NULL)
            OR
            (payout_policy = 'PARTIAL_ALLOWED')
        )
);

CREATE INDEX IF NOT EXISTS ix_vendor_terms_vendor_effective_from
    ON vendor_terms (vendor_id, effective_from DESC);

CREATE INDEX IF NOT EXISTS ix_vendor_terms_vendor_active_default
    ON vendor_terms (vendor_id, is_active, is_default);

CREATE UNIQUE INDEX IF NOT EXISTS uq_vendor_terms_default_per_vendor
    ON vendor_terms (vendor_id)
    WHERE is_default;

CREATE TABLE IF NOT EXISTS vendor_invoice_files (
    invoice_file_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id UUID NOT NULL REFERENCES vendor_invoices(invoice_id) ON DELETE CASCADE,

    attachment_type attachment_type NOT NULL DEFAULT 'INVOICE_PDF',
    uploaded_by_user_id UUID NOT NULL REFERENCES vendor_users(user_id),

    file_name TEXT NOT NULL,
    content_type TEXT NULL,
    file_size_bytes BIGINT NULL,
    checksum_sha256 TEXT NULL,

    storage_provider TEXT NOT NULL DEFAULT 'SUPABASE_STORAGE',
    bucket_name TEXT NOT NULL DEFAULT 'vendor-invoice',
    storage_path TEXT NOT NULL,
    storage_url TEXT NOT NULL,

    version_no INTEGER NOT NULL DEFAULT 1,
    is_primary BOOLEAN NOT NULL DEFAULT TRUE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT vendor_invoice_files_file_size_check
        CHECK (file_size_bytes IS NULL OR file_size_bytes > 0),
    CONSTRAINT vendor_invoice_files_version_no_check
        CHECK (version_no > 0),
    CONSTRAINT vendor_invoice_files_checksum_sha256_check
        CHECK (checksum_sha256 IS NULL OR checksum_sha256 ~ '^[A-Fa-f0-9]{64}$')
);

CREATE INDEX IF NOT EXISTS ix_vendor_invoice_files_invoice_uploaded_at
    ON vendor_invoice_files (invoice_id, uploaded_at DESC);

CREATE INDEX IF NOT EXISTS ix_vendor_invoice_files_invoice_active
    ON vendor_invoice_files (invoice_id, is_active);

CREATE UNIQUE INDEX IF NOT EXISTS uq_vendor_invoice_files_storage_path
    ON vendor_invoice_files (bucket_name, storage_path);

CREATE UNIQUE INDEX IF NOT EXISTS uq_vendor_invoice_files_primary_per_invoice
    ON vendor_invoice_files (invoice_id)
    WHERE is_primary AND is_active;
