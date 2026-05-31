ALTER TABLE workers
    RENAME COLUMN worker_name TO display_name;

ALTER TABLE workers
    ADD COLUMN IF NOT EXISTS vendor_id UUID NULL REFERENCES vendors(vendor_id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS first_name TEXT NULL,
    ADD COLUMN IF NOT EXISTS last_name TEXT NULL,
    ADD COLUMN IF NOT EXISTS default_pay_rate NUMERIC(14, 2) NULL,
    ADD COLUMN IF NOT EXISTS default_bill_rate NUMERIC(14, 2) NULL,
    ADD COLUMN IF NOT EXISTS currency_code CHAR(3) NOT NULL DEFAULT 'USD',
    ADD COLUMN IF NOT EXISTS qb_item_id TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_item_name TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_parent_item_name TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_expense_account_ref TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_income_account_ref TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_tax_code_ref TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_sync_token TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_active BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS qb_created_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS qb_last_updated_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS notes TEXT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'workers_default_pay_rate_check'
    ) THEN
        ALTER TABLE workers
            ADD CONSTRAINT workers_default_pay_rate_check
            CHECK (default_pay_rate IS NULL OR default_pay_rate >= 0);
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'workers_default_bill_rate_check'
    ) THEN
        ALTER TABLE workers
            ADD CONSTRAINT workers_default_bill_rate_check
            CHECK (default_bill_rate IS NULL OR default_bill_rate >= 0);
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_workers_external_worker_id
    ON workers (external_worker_id)
    WHERE external_worker_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_workers_qb_item_id
    ON workers (qb_item_id)
    WHERE qb_item_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_workers_vendor_display_name
    ON workers (vendor_id, display_name);

CREATE INDEX IF NOT EXISTS ix_workers_vendor_qb_item_id
    ON workers (vendor_id, qb_item_id);
