-- Candidate Sourcing :: JobDiva pipeline-activity mirror (full recruitment model).
--
-- Mirrors /bi/NewUpdatedSubmittalInterviewHireActivityRecords. Each row is a
-- candidate's record against a job order and carries the full lifecycle:
-- submittal -> interview -> hire/start -> placement, plus rejection and
-- termination, the people involved, rate/fee terms, and JobDiva timestamps.
--
-- PURELY ADDITIVE. Region captured on every row. raw_payload_json keeps the
-- complete record for resilience to upstream field changes.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS jobdiva_activities (
    jobdiva_activity_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    -- Identity / region / job link
    activity_id            TEXT NULL,
    region                 TEXT NOT NULL,
    candidate_id           TEXT NULL,
    job_id                 TEXT NULL,
    job_reference_number   TEXT NULL,
    job_title              TEXT NULL,

    -- Candidate
    candidate_first_name   TEXT NULL,
    candidate_last_name    TEXT NULL,
    candidate_email        TEXT NULL,
    candidate_name         TEXT NULL,

    -- Company / contact / division
    company_id             TEXT NULL,
    company_name           TEXT NULL,
    contact_id             TEXT NULL,
    contact_first_name     TEXT NULL,
    contact_last_name      TEXT NULL,
    division               TEXT NULL,

    -- People (recruiter / sales / acting user)
    primary_recruiter_id        TEXT NULL,
    primary_recruiter_name      TEXT NULL,
    primary_sales_id            TEXT NULL,
    primary_sales_first_name    TEXT NULL,
    primary_sales_last_name     TEXT NULL,
    user_id                     TEXT NULL,
    user_first_name             TEXT NULL,
    user_last_name              TEXT NULL,
    updated_by_user_id          TEXT NULL,

    -- Stage: submittal
    submittal_date          TIMESTAMPTZ NULL,
    internal_submittal_flag BOOLEAN NULL,
    external_submittal_flag BOOLEAN NULL,

    -- Stage: reject
    reject_flag             BOOLEAN NULL,
    reject_reason           TEXT NULL,
    internal_reject_date    TIMESTAMPTZ NULL,
    external_reject_date    TIMESTAMPTZ NULL,

    -- Stage: interview
    interview_flag          BOOLEAN NULL,
    interview_date          TIMESTAMPTZ NULL,
    interview_schedule_date TIMESTAMPTZ NULL,
    interview_timezone_id   TEXT NULL,
    interview_type          TEXT NULL,

    -- Stage: hire / start / placement
    hire_flag               BOOLEAN NULL,
    hire_history            TEXT NULL,
    placement_date          TIMESTAMPTZ NULL,
    start_date              TIMESTAMPTZ NULL,
    end_date                TIMESTAMPTZ NULL,
    start_status            TEXT NULL,

    -- Stage: termination
    termination_date        TIMESTAMPTZ NULL,
    termination_reason      TEXT NULL,
    termination_note        TEXT NULL,

    -- Status / performance
    vms_status              TEXT NULL,
    performance_code        TEXT NULL,

    -- Financial
    quoted_bill_rate        NUMERIC(14, 2) NULL,
    agreed_bill_rate        NUMERIC(14, 2) NULL,
    agreed_pay_rate         NUMERIC(14, 2) NULL,
    agreed_on               TIMESTAMPTZ NULL,
    bill_frequency          TEXT NULL,
    pay_frequency           TEXT NULL,
    bill_rate_currency      TEXT NULL,
    currency                TEXT NULL,
    corp_to_corp            BOOLEAN NULL,
    fee                     NUMERIC(14, 2) NULL,
    fee_percent             NUMERIC(9, 4) NULL,
    fee_type                TEXT NULL,

    -- JobDiva-side timestamps
    date_created            TIMESTAMPTZ NULL,
    date_updated            TIMESTAMPTZ NULL,
    date_user_field_updated TIMESTAMPTZ NULL,

    -- Raw + sync bookkeeping
    raw_payload_json        JSONB NULL,
    last_synced_at          TIMESTAMPTZ NULL,

    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT jobdiva_activities_region_check
        CHECK (region IN ('USA', 'INDIA'))
);

-- Dedupe on the JobDiva activity id within a region when we have one.
CREATE UNIQUE INDEX IF NOT EXISTS uq_jobdiva_activities_activity_region
    ON jobdiva_activities (region, activity_id)
    WHERE activity_id IS NOT NULL;

-- Primary access pattern: count / list pipeline per job order.
CREATE INDEX IF NOT EXISTS ix_jobdiva_activities_region_job
    ON jobdiva_activities (region, job_id);

CREATE INDEX IF NOT EXISTS ix_jobdiva_activities_region_candidate
    ON jobdiva_activities (region, candidate_id);
