-- Candidate Sourcing :: expand jobdiva_activities to the full JobDiva
-- recruitment-stage field set.
--
-- The initial table stored a small subset of activity fields. JobDiva's
-- activity feed carries the complete candidate lifecycle (people, interview
-- scheduling, hire/start/placement, termination, rates, fees, timestamps).
-- This migration ADDs the remaining columns. Idempotent + additive: every
-- statement is ADD COLUMN IF NOT EXISTS, so it is safe to re-run and never
-- alters or drops existing columns/data.

ALTER TABLE jobdiva_activities
    ADD COLUMN IF NOT EXISTS job_reference_number     TEXT,
    ADD COLUMN IF NOT EXISTS job_title                TEXT,
    ADD COLUMN IF NOT EXISTS candidate_first_name     TEXT,
    ADD COLUMN IF NOT EXISTS candidate_last_name      TEXT,
    ADD COLUMN IF NOT EXISTS candidate_email          TEXT,
    ADD COLUMN IF NOT EXISTS company_id               TEXT,
    ADD COLUMN IF NOT EXISTS company_name             TEXT,
    ADD COLUMN IF NOT EXISTS contact_id               TEXT,
    ADD COLUMN IF NOT EXISTS contact_first_name       TEXT,
    ADD COLUMN IF NOT EXISTS contact_last_name        TEXT,
    ADD COLUMN IF NOT EXISTS division                 TEXT,
    ADD COLUMN IF NOT EXISTS primary_recruiter_id     TEXT,
    ADD COLUMN IF NOT EXISTS primary_recruiter_name   TEXT,
    ADD COLUMN IF NOT EXISTS primary_sales_id         TEXT,
    ADD COLUMN IF NOT EXISTS primary_sales_first_name TEXT,
    ADD COLUMN IF NOT EXISTS primary_sales_last_name  TEXT,
    ADD COLUMN IF NOT EXISTS user_id                  TEXT,
    ADD COLUMN IF NOT EXISTS user_first_name          TEXT,
    ADD COLUMN IF NOT EXISTS user_last_name           TEXT,
    ADD COLUMN IF NOT EXISTS updated_by_user_id       TEXT,
    ADD COLUMN IF NOT EXISTS interview_schedule_date  TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS interview_timezone_id    TEXT,
    ADD COLUMN IF NOT EXISTS interview_type           TEXT,
    ADD COLUMN IF NOT EXISTS hire_history             TEXT,
    ADD COLUMN IF NOT EXISTS start_status             TEXT,
    ADD COLUMN IF NOT EXISTS termination_date         TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS termination_reason       TEXT,
    ADD COLUMN IF NOT EXISTS termination_note         TEXT,
    ADD COLUMN IF NOT EXISTS vms_status               TEXT,
    ADD COLUMN IF NOT EXISTS performance_code         TEXT,
    ADD COLUMN IF NOT EXISTS quoted_bill_rate         NUMERIC(14, 2),
    ADD COLUMN IF NOT EXISTS agreed_bill_rate         NUMERIC(14, 2),
    ADD COLUMN IF NOT EXISTS agreed_pay_rate          NUMERIC(14, 2),
    ADD COLUMN IF NOT EXISTS agreed_on                TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS bill_frequency           TEXT,
    ADD COLUMN IF NOT EXISTS pay_frequency            TEXT,
    ADD COLUMN IF NOT EXISTS bill_rate_currency       TEXT,
    ADD COLUMN IF NOT EXISTS currency                 TEXT,
    ADD COLUMN IF NOT EXISTS corp_to_corp             BOOLEAN,
    ADD COLUMN IF NOT EXISTS fee                      NUMERIC(14, 2),
    ADD COLUMN IF NOT EXISTS fee_percent              NUMERIC(9, 4),
    ADD COLUMN IF NOT EXISTS fee_type                 TEXT,
    ADD COLUMN IF NOT EXISTS date_created             TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS date_updated             TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS date_user_field_updated  TIMESTAMPTZ;
