-- Candidate Sourcing :: vendor outreach log.
--
-- One row per email sent to a vendor requesting candidates for a role
-- (or an ad-hoc JD). PURELY ADDITIVE. Powers the Vendor Outreach screen and the
-- audit of "who we emailed for what".

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS vendor_outreach (
    outreach_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vendor_id       UUID NOT NULL REFERENCES vendors(vendor_id) ON DELETE CASCADE,

    -- Source role (synced job) — null for ad-hoc pasted JD.
    requirement_id  UUID NULL REFERENCES jobdiva_jobs(jobdiva_job_id) ON DELETE SET NULL,
    job_id          TEXT NULL,
    region          TEXT NULL,
    job_title       TEXT NULL,
    jd_excerpt      TEXT NULL,

    -- Email
    recipient_email TEXT NULL,
    subject         TEXT NULL,
    status          TEXT NOT NULL DEFAULT 'SENT',   -- SENT | FAILED | SKIPPED
    error_message   TEXT NULL,

    -- Match context (why this vendor)
    match_score     INTEGER NULL,
    matched_terms   JSONB NULL,

    sent_by_internal_user_id UUID NULL REFERENCES internal_users(internal_user_id),
    sent_at         TIMESTAMPTZ NULL,

    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_vendor_outreach_vendor ON vendor_outreach (vendor_id);
CREATE INDEX IF NOT EXISTS ix_vendor_outreach_requirement ON vendor_outreach (requirement_id);
CREATE INDEX IF NOT EXISTS ix_vendor_outreach_sent_at ON vendor_outreach (sent_at DESC);
