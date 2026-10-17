-- Candidate Sourcing :: thread token + replied tracking on outreach.
--
-- thread_token is embedded as [VP-<token>] in the outreach email subject so a
-- vendor's reply (which keeps the subject) can be correlated back to this exact
-- outreach row. replied_at is set when an inbound reply is matched.
-- Idempotent + additive.

ALTER TABLE vendor_outreach
    ADD COLUMN IF NOT EXISTS thread_token TEXT,
    ADD COLUMN IF NOT EXISTS replied_at   TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS uq_vendor_outreach_thread_token
    ON vendor_outreach (thread_token)
    WHERE thread_token IS NOT NULL;
