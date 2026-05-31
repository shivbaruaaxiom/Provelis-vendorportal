CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS qb_api_logs (
    log_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    realm_id TEXT NULL,
    environment VARCHAR(32) NULL,
    api_area VARCHAR(32) NOT NULL,
    operation VARCHAR(120) NULL,
    method VARCHAR(12) NOT NULL,
    url TEXT NOT NULL,
    path TEXT NULL,
    query_string TEXT NULL,
    qbo_entity VARCHAR(80) NULL,
    status_code INTEGER NULL,
    intuit_tid VARCHAR(255) NULL,
    success BOOLEAN NOT NULL DEFAULT false,
    error_type VARCHAR(120) NOT NULL,
    error_message TEXT NOT NULL,
    error_detail TEXT NULL,
    request_body_json JSONB NULL,
    response_body_json JSONB NULL,
    response_body_text TEXT NULL
);

CREATE INDEX IF NOT EXISTS ix_qb_api_logs_intuit_tid
    ON qb_api_logs (intuit_tid);

CREATE INDEX IF NOT EXISTS ix_qb_api_logs_realm_created_at
    ON qb_api_logs (realm_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ix_qb_api_logs_status_created_at
    ON qb_api_logs (status_code, created_at DESC);
