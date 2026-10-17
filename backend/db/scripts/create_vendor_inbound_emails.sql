-- Candidate Sourcing :: inbound vendor-reply emails (raw log + correlation).
--
-- One row per inbound message scanned from the MS Graph mailbox. Deduped by
-- graph_message_id. Records how the reply was correlated to an outreach and
-- what submission (if any) it produced. PURELY ADDITIVE.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS vendor_inbound_emails (
    inbound_email_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    graph_message_id     TEXT NOT NULL,
    graph_conversation_id TEXT NULL,
    mailbox_upn          TEXT NULL,

    sender_address       TEXT NULL,
    sender_name          TEXT NULL,
    subject              TEXT NULL,
    body_preview         TEXT NULL,
    has_attachments      BOOLEAN NOT NULL DEFAULT FALSE,
    received_at          TIMESTAMPTZ NULL,

    -- Correlation
    thread_token         TEXT NULL,
    matched_outreach_id  UUID NULL REFERENCES vendor_outreach(outreach_id) ON DELETE SET NULL,
    created_submission_id UUID NULL,  -- FK added after vendor_submissions gains the column

    decision             TEXT NOT NULL DEFAULT 'PENDING',
        -- PENDING | MATCHED_CREATED | NO_TOKEN | NO_MATCH | DUPLICATE | IGNORED | ERROR
    decision_reason      TEXT NULL,
    processed            BOOLEAN NOT NULL DEFAULT FALSE,

    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_vendor_inbound_emails_graph_message_id UNIQUE (graph_message_id)
);

CREATE INDEX IF NOT EXISTS ix_vendor_inbound_emails_thread_token
    ON vendor_inbound_emails (thread_token) WHERE thread_token IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_vendor_inbound_emails_decision
    ON vendor_inbound_emails (decision);
CREATE INDEX IF NOT EXISTS ix_vendor_inbound_emails_received
    ON vendor_inbound_emails (received_at DESC);
