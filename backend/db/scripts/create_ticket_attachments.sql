CREATE TABLE IF NOT EXISTS ticket_attachments (
    attachment_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES tickets(ticket_id) ON DELETE CASCADE,
    uploaded_by_user_id UUID NULL,
    file_name TEXT NOT NULL,
    content_type TEXT NOT NULL,
    file_size INTEGER NOT NULL CHECK (file_size > 0),
    storage_provider TEXT NULL,
    bucket_name TEXT NULL,
    storage_path TEXT NULL,
    file_data BYTEA NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ticket_attachments_ticket_id
    ON ticket_attachments(ticket_id, created_at);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ticket_attachments_storage_path
    ON ticket_attachments(bucket_name, storage_path)
    WHERE storage_path IS NOT NULL;
