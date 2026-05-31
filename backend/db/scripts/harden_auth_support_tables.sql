CREATE TABLE IF NOT EXISTS vendor_user_invites (
    invite_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES vendor_users(user_id),
    vendor_id UUID NOT NULL REFERENCES vendors(vendor_id),
    email VARCHAR NOT NULL,
    token_hash VARCHAR NOT NULL,
    invited_by_user_id UUID NULL REFERENCES internal_users(internal_user_id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ NULL,
    revoked_at TIMESTAMPTZ NULL,
    last_sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'password_reset_requests_user_type_check'
    ) THEN
        ALTER TABLE password_reset_requests
            ADD CONSTRAINT password_reset_requests_user_type_check
            CHECK (user_type IN ('internal', 'vendor'));
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'password_reset_requests_attempt_count_check'
    ) THEN
        ALTER TABLE password_reset_requests
            ADD CONSTRAINT password_reset_requests_attempt_count_check
            CHECK (verification_attempt_count >= 0);
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'password_reset_requests_reset_token_pair_check'
    ) THEN
        ALTER TABLE password_reset_requests
            ADD CONSTRAINT password_reset_requests_reset_token_pair_check
            CHECK (
                (reset_token_hash IS NULL AND reset_token_expires_at IS NULL)
                OR (reset_token_hash IS NOT NULL AND reset_token_expires_at IS NOT NULL)
            );
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'vendor_user_invites_expiry_check'
    ) THEN
        ALTER TABLE vendor_user_invites
            ADD CONSTRAINT vendor_user_invites_expiry_check
            CHECK (expires_at > created_at);
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'vendor_user_invites_used_at_check'
    ) THEN
        ALTER TABLE vendor_user_invites
            ADD CONSTRAINT vendor_user_invites_used_at_check
            CHECK (used_at IS NULL OR used_at >= created_at);
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'vendor_user_invites_revoked_at_check'
    ) THEN
        ALTER TABLE vendor_user_invites
            ADD CONSTRAINT vendor_user_invites_revoked_at_check
            CHECK (revoked_at IS NULL OR revoked_at >= created_at);
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'vendor_user_invites_last_sent_at_check'
    ) THEN
        ALTER TABLE vendor_user_invites
            ADD CONSTRAINT vendor_user_invites_last_sent_at_check
            CHECK (last_sent_at >= created_at);
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'vendor_user_invites_token_hash_key'
    ) THEN
        ALTER TABLE vendor_user_invites
            ADD CONSTRAINT vendor_user_invites_token_hash_key UNIQUE (token_hash);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_vendor_user_invites_user_id
    ON vendor_user_invites (user_id);

CREATE INDEX IF NOT EXISTS idx_vendor_user_invites_vendor_id
    ON vendor_user_invites (vendor_id);

CREATE INDEX IF NOT EXISTS idx_vendor_user_invites_email
    ON vendor_user_invites (email);

CREATE INDEX IF NOT EXISTS idx_vendor_user_invites_expires_at
    ON vendor_user_invites (expires_at);

