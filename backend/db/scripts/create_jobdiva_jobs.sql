-- Candidate Sourcing :: JobDiva open-jobs mirror.
--
-- Mirrors JobDiva job orders pulled from /bi/OpenJobsList (list) and enriched
-- from /bi/JobDetail (description, skills). PURELY ADDITIVE — does not touch any
-- existing table. Region (USA | INDIA) is captured on every row so each job is
-- clearly attributable to its source JobDiva environment.
--
-- Column names follow the JobDiva response field aliases; the raw response is
-- also stored in raw_payload_json so we never lose data if a field is renamed
-- or added upstream.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS jobdiva_jobs (
    jobdiva_job_id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    -- Identity / region
    job_id              TEXT NOT NULL,                 -- JobDiva JOBID
    region              TEXT NOT NULL,                 -- USA | INDIA
    jobdiva_no          TEXT NULL,                     -- JOBDIVANO (human ref e.g. 26-01232)
    optional_reference_no TEXT NULL,

    -- Ownership / client
    division_id         TEXT NULL,
    division_name       TEXT NULL,
    company_id          TEXT NULL,
    company_name        TEXT NULL,
    primary_recruiter_id TEXT NULL,
    primary_sales_id    TEXT NULL,
    primary_owner_id    TEXT NULL,
    contact_id          TEXT NULL,
    contact_name        TEXT NULL,

    -- Dates
    issue_date          TIMESTAMPTZ NULL,
    date_updated        TIMESTAMPTZ NULL,
    start_date          TIMESTAMPTZ NULL,
    end_date            TIMESTAMPTZ NULL,
    submittal_due       TIMESTAMPTZ NULL,

    -- Demand / status  (the gap signal lives here: fills vs openings)
    position_type       TEXT NULL,
    job_status          TEXT NULL,
    title               TEXT NULL,
    openings            INTEGER NULL,
    fills               INTEGER NULL,
    max_allowed_submittals INTEGER NULL,

    -- Location
    city                TEXT NULL,
    state               TEXT NULL,
    zipcode             TEXT NULL,
    country             TEXT NULL,
    onsite_flexibility  TEXT NULL,
    remote_percentage   TEXT NULL,

    -- Rates
    bill_rate_min       NUMERIC(14, 2) NULL,
    bill_rate_max       NUMERIC(14, 2) NULL,
    bill_frequency      TEXT NULL,
    pay_rate_min        NUMERIC(14, 2) NULL,
    pay_rate_max        NUMERIC(14, 2) NULL,
    pay_frequency       TEXT NULL,
    currency            TEXT NULL,
    priority            TEXT NULL,

    -- Detail (from /bi/JobDetail) — used for vendor matching + email content
    job_description     TEXT NULL,
    skills              TEXT NULL,
    remarks             TEXT NULL,
    submittal_instruction TEXT NULL,
    detail_synced_at    TIMESTAMPTZ NULL,

    -- Raw + sync bookkeeping
    raw_payload_json    JSONB NULL,
    sync_status         TEXT NOT NULL DEFAULT 'pending',  -- pending | synced | failed
    last_synced_at      TIMESTAMPTZ NULL,

    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT jobdiva_jobs_region_check
        CHECK (region IN ('USA', 'INDIA')),
    CONSTRAINT uq_jobdiva_jobs_job_id_region
        UNIQUE (job_id, region)
);

-- A job order is unique per (job_id, region); a JOBID could in theory repeat
-- across the two independent JobDiva environments.
CREATE INDEX IF NOT EXISTS ix_jobdiva_jobs_region_status
    ON jobdiva_jobs (region, job_status);

CREATE INDEX IF NOT EXISTS ix_jobdiva_jobs_region_sync_status
    ON jobdiva_jobs (region, sync_status);

-- Fast lookup of underfilled roles (more openings than fills).
CREATE INDEX IF NOT EXISTS ix_jobdiva_jobs_underfilled
    ON jobdiva_jobs (region)
    WHERE openings IS NOT NULL AND fills IS NOT NULL AND fills < openings;
