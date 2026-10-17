-- Candidate Sourcing :: vendor submissions.
--
-- Candidates a vendor sent in response to outreach. Captured manually for now
-- (no inbound-email parsing yet). PURELY ADDITIVE. Powers the Submissions page.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS vendor_submissions (
    submission_id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vendor_id       UUID NOT NULL REFERENCES vendors(vendor_id) ON DELETE CASCADE,

    -- Source role (synced job) — optional.
    requirement_id  UUID NULL REFERENCES jobdiva_jobs(jobdiva_job_id) ON DELETE SET NULL,
    job_title       TEXT NULL,
    outreach_id     UUID NULL REFERENCES vendor_outreach(outreach_id) ON DELETE SET NULL,

    -- Candidate
    candidate_name      TEXT NOT NULL,
    candidate_email     TEXT NULL,
    candidate_phone     TEXT NULL,
    current_location    TEXT NULL,
    availability        TEXT NULL,
    pay_rate            TEXT NULL,
    resume_url          TEXT NULL,
    notes               TEXT NULL,

    status          TEXT NOT NULL DEFAULT 'NEW',  -- NEW | IN_REVIEW | PUSHED_TO_JOBDIVA | REJECTED

    created_by_internal_user_id UUID NULL REFERENCES internal_users(internal_user_id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_vendor_submissions_vendor ON vendor_submissions (vendor_id);
CREATE INDEX IF NOT EXISTS ix_vendor_submissions_requirement ON vendor_submissions (requirement_id);
CREATE INDEX IF NOT EXISTS ix_vendor_submissions_status ON vendor_submissions (status);
