ALTER TABLE ticket_attachments
    ADD COLUMN IF NOT EXISTS storage_provider TEXT NULL,
    ADD COLUMN IF NOT EXISTS bucket_name TEXT NULL,
    ADD COLUMN IF NOT EXISTS storage_path TEXT NULL;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_name = 'ticket_attachments'
          AND column_name = 'file_data'
    ) THEN
        ALTER TABLE ticket_attachments
            ALTER COLUMN file_data DROP NOT NULL;
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_ticket_attachments_storage_path
    ON ticket_attachments(bucket_name, storage_path)
    WHERE storage_path IS NOT NULL;
