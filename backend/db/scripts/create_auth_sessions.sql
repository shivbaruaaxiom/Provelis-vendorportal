CREATE TABLE IF NOT EXISTS auth_sessions (
    auth_session_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_type VARCHAR(20) NOT NULL,
    internal_user_id UUID NULL REFERENCES internal_users (internal_user_id),
    vendor_user_id UUID NULL REFERENCES vendor_users (user_id),
    issued_at TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT auth_sessions_user_type_check
        CHECK (user_type IN ('internal', 'vendor')),
    CONSTRAINT auth_sessions_target_check
        CHECK (
            (internal_user_id IS NOT NULL AND vendor_user_id IS NULL)
            OR (internal_user_id IS NULL AND vendor_user_id IS NOT NULL)
        )
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_internal_user_id
    ON auth_sessions (internal_user_id);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_vendor_user_id
    ON auth_sessions (vendor_user_id);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires_at
    ON auth_sessions (expires_at);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_revoked_at
    ON auth_sessions (revoked_at);
