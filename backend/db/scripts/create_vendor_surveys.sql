-- Candidate Sourcing :: vendor availability survey.
--
-- A standing campaign Axiom blasts to all active vendors asking what talent
-- they have / expect to have available. Responses enrich vendor_sourcing_profiles
-- so the JD->vendor matcher has real signal instead of sparse tags.
--
-- Two tables:
--   vendor_survey_invites    — one (upserted) row per vendor: the tokenized link.
--   vendor_survey_responses  — the answers a vendor submitted (one per invite).
-- PURELY ADDITIVE.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS vendor_survey_invites (
    invite_id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vendor_id       UUID NOT NULL REFERENCES vendors(vendor_id) ON DELETE CASCADE,
    email           TEXT NOT NULL,
    token_hash      TEXT NOT NULL,

    status          TEXT NOT NULL DEFAULT 'SENT',   -- SENT | FAILED
    error_message   TEXT NULL,

    sent_at         TIMESTAMPTZ NULL,
    opened_at       TIMESTAMPTZ NULL,
    responded_at    TIMESTAMPTZ NULL,
    expires_at      TIMESTAMPTZ NOT NULL,

    sent_by_internal_user_id UUID NULL REFERENCES internal_users(internal_user_id),

    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT vendor_survey_invites_vendor_key UNIQUE (vendor_id),
    CONSTRAINT vendor_survey_invites_token_hash_key UNIQUE (token_hash)
);

CREATE INDEX IF NOT EXISTS ix_vendor_survey_invites_vendor ON vendor_survey_invites (vendor_id);
CREATE INDEX IF NOT EXISTS ix_vendor_survey_invites_token ON vendor_survey_invites (token_hash);

CREATE TABLE IF NOT EXISTS vendor_survey_responses (
    response_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invite_id       UUID NOT NULL REFERENCES vendor_survey_invites(invite_id) ON DELETE CASCADE,
    vendor_id       UUID NOT NULL REFERENCES vendors(vendor_id) ON DELETE CASCADE,
    answers         JSONB NOT NULL DEFAULT '{}'::jsonb,
    submitted_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT vendor_survey_responses_invite_key UNIQUE (invite_id)
);

CREATE INDEX IF NOT EXISTS ix_vendor_survey_responses_vendor ON vendor_survey_responses (vendor_id);
