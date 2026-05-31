ALTER TABLE vendors
    ADD COLUMN IF NOT EXISTS qb_display_name TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_company_name TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_primary_email TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_primary_phone TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_account_number TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_sync_token TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_active BOOLEAN NULL,
    ADD COLUMN IF NOT EXISTS qb_created_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS qb_last_updated_at TIMESTAMPTZ NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_vendors_qb_vendor_id
    ON vendors (qb_vendor_id)
    WHERE qb_vendor_id IS NOT NULL;
