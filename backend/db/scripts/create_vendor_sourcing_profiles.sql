-- Candidate Sourcing :: vendor sourcing profiles.
--
-- The match signal for JD -> vendor targeting. Kept in a SEPARATE table (1:1
-- with vendors) so the QuickBooks-synced `vendors` table is never modified and
-- QB syncs can't clobber these fields. PURELY ADDITIVE.
--
-- specializations / industries are free-form tag arrays (JSONB) editable by
-- Axiom; description is free text. profile_text is a denormalised search blob
-- (tags + industries + description + seeded history) used by the matcher.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS vendor_sourcing_profiles (
    profile_id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vendor_id       UUID NOT NULL REFERENCES vendors(vendor_id) ON DELETE CASCADE,

    specializations JSONB NOT NULL DEFAULT '[]'::jsonb,  -- e.g. ["DevOps","SAP FICO"]
    industries      JSONB NOT NULL DEFAULT '[]'::jsonb,  -- e.g. ["Healthcare","Finance"]
    description     TEXT NULL,                            -- free-text coverage/notes
    locations       JSONB NOT NULL DEFAULT '[]'::jsonb,  -- optional geo coverage

    -- Denormalised lowercase search blob the matcher scores against.
    profile_text    TEXT NULL,

    -- Bootstrap context from history (display only; not strong match signal).
    candidate_count INTEGER NOT NULL DEFAULT 0,
    seeded_at       TIMESTAMPTZ NULL,
    updated_by_internal_user_id UUID NULL REFERENCES internal_users(internal_user_id),

    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_vendor_sourcing_profiles_vendor UNIQUE (vendor_id)
);

CREATE INDEX IF NOT EXISTS ix_vendor_sourcing_profiles_vendor
    ON vendor_sourcing_profiles (vendor_id);
