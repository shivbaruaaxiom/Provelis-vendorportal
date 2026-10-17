-- Candidate Sourcing :: JobDiva push traceability on submissions.
--
-- Records the JobDiva candidate + submittal ids created when an Axiom user
-- manually pushes a submission into JobDiva, plus push timestamp / last error.
-- Idempotent + additive.

ALTER TABLE vendor_submissions
    ADD COLUMN IF NOT EXISTS jobdiva_candidate_id TEXT,
    ADD COLUMN IF NOT EXISTS jobdiva_submittal_id TEXT,
    ADD COLUMN IF NOT EXISTS pushed_at            TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS push_error           TEXT;
