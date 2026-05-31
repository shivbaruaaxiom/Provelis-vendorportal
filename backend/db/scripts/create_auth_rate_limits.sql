CREATE TABLE IF NOT EXISTS auth_rate_limits (
    rate_limit_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    action VARCHAR(50) NOT NULL,
    scope_type VARCHAR(20) NOT NULL,
    scope_value VARCHAR(255) NOT NULL,
    attempt_count INTEGER NOT NULL DEFAULT 0,
    window_started_at TIMESTAMPTZ NOT NULL,
    blocked_until TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT auth_rate_limits_attempt_count_check CHECK (
        attempt_count >= 0
    ),
    CONSTRAINT auth_rate_limits_blocked_until_check CHECK (
        blocked_until IS NULL OR blocked_until >= window_started_at
    ),
    CONSTRAINT auth_rate_limits_action_scope_key UNIQUE (
        action,
        scope_type,
        scope_value
    )
);

CREATE INDEX IF NOT EXISTS idx_auth_rate_limits_blocked_until
    ON auth_rate_limits (blocked_until);
