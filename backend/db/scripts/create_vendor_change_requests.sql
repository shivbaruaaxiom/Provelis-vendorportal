-- Vendor self-serve account change requests. A vendor proposes a change (e.g. a new
-- bill-to address); an Axiom user reviews it; on approval the change is written back to
-- QuickBooks (the source of truth) and re-synced locally.
--
-- Run once against the portal database:
--   psql -d vendor_portal -f create_vendor_change_requests.sql

DO $$ BEGIN
    CREATE TYPE vendor_change_request_type AS ENUM ('BILL_TO_ADDRESS');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE vendor_change_request_status AS ENUM (
        'PENDING_REVIEW', 'APPROVED', 'REJECTED', 'CANCELLED'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS vendor_change_requests (
    change_request_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vendor_id UUID NOT NULL REFERENCES vendors(vendor_id) ON DELETE CASCADE,
    request_type vendor_change_request_type NOT NULL,
    status vendor_change_request_status NOT NULL DEFAULT 'PENDING_REVIEW',
    current_value JSONB,
    proposed_value JSONB NOT NULL,
    requested_by_user_id UUID REFERENCES vendor_users(user_id),
    reviewed_by_internal_user_id UUID REFERENCES internal_users(internal_user_id),
    review_note TEXT,
    requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_vendor_change_requests_vendor_id
    ON vendor_change_requests (vendor_id, requested_at DESC);

-- Speeds up the Axiom review queue (pending requests across all vendors).
CREATE INDEX IF NOT EXISTS ix_vendor_change_requests_status
    ON vendor_change_requests (status, requested_at DESC);
