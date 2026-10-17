-- Candidate Sourcing :: submission source + stored resume + inbound link.
--
-- source distinguishes MANUAL entries from EMAIL (auto-ingested vendor replies).
-- The resume_* columns hold a resume attachment stored in blob storage.
-- Idempotent + additive.

ALTER TABLE vendor_submissions
    ADD COLUMN IF NOT EXISTS source              TEXT NOT NULL DEFAULT 'MANUAL',  -- MANUAL | EMAIL
    ADD COLUMN IF NOT EXISTS inbound_email_id     UUID
        REFERENCES vendor_inbound_emails(inbound_email_id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS resume_file_name     TEXT,
    ADD COLUMN IF NOT EXISTS resume_bucket        TEXT,
    ADD COLUMN IF NOT EXISTS resume_storage_path  TEXT,
    ADD COLUMN IF NOT EXISTS resume_storage_url   TEXT,
    ADD COLUMN IF NOT EXISTS resume_content_type  TEXT;

-- Now that vendor_submissions exists with the column, complete the back-link FK
-- from inbound emails to the submission they produced.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fk_inbound_created_submission'
    ) THEN
        ALTER TABLE vendor_inbound_emails
            ADD CONSTRAINT fk_inbound_created_submission
            FOREIGN KEY (created_submission_id)
            REFERENCES vendor_submissions(submission_id) ON DELETE SET NULL;
    END IF;
END $$;
