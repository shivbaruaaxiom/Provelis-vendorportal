CREATE TABLE IF NOT EXISTS password_reset_requests (
    request_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_type VARCHAR(20) NOT NULL,
    internal_user_id UUID NULL REFERENCES internal_users(internal_user_id),
    vendor_user_id UUID NULL REFERENCES vendor_users(user_id),
    email VARCHAR NOT NULL,
    otp_code_hash VARCHAR NOT NULL,
    otp_expires_at TIMESTAMPTZ NOT NULL,
    otp_sent_at TIMESTAMPTZ NOT NULL,
    otp_verified_at TIMESTAMPTZ NULL,
    reset_token_hash VARCHAR NULL,
    reset_token_expires_at TIMESTAMPTZ NULL,
    verification_attempt_count INTEGER NOT NULL DEFAULT 0,
    invalidated_at TIMESTAMPTZ NULL,
    used_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT password_reset_requests_user_type_check CHECK (
        user_type IN ('internal', 'vendor')
    ),
    CONSTRAINT password_reset_requests_target_check CHECK (
        (internal_user_id IS NOT NULL AND vendor_user_id IS NULL)
        OR (internal_user_id IS NULL AND vendor_user_id IS NOT NULL)
    ),
    CONSTRAINT password_reset_requests_attempt_count_check CHECK (
        verification_attempt_count >= 0
    ),
    CONSTRAINT password_reset_requests_reset_token_pair_check CHECK (
        (reset_token_hash IS NULL AND reset_token_expires_at IS NULL)
        OR (reset_token_hash IS NOT NULL AND reset_token_expires_at IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_password_reset_requests_email
    ON password_reset_requests (email);

CREATE INDEX IF NOT EXISTS idx_password_reset_requests_reset_token_hash
    ON password_reset_requests (reset_token_hash);
