CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE quickbooks_sync_status AS ENUM (
    'IDLE',
    'RUNNING',
    'SUCCESS',
    'FAILED'
);

CREATE TYPE quickbooks_sync_trigger_source AS ENUM (
    'MANUAL',
    'SCHEDULED',
    'WEBHOOK',
    'CDC_RECOVERY'
);

CREATE TABLE qb_sync_state (
    sync_state_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    realm_id TEXT NOT NULL REFERENCES quickbooks_connections(realm_id),
    entity_name TEXT NOT NULL,
    last_successful_sync_at TIMESTAMPTZ NULL,
    last_cdc_synced_at TIMESTAMPTZ NULL,
    last_started_at TIMESTAMPTZ NULL,
    last_status quickbooks_sync_status NOT NULL DEFAULT 'IDLE',
    last_error TEXT NULL,
    last_run_id UUID NULL,
    CONSTRAINT uq_qb_sync_state_realm_entity UNIQUE (realm_id, entity_name)
);

CREATE INDEX ix_qb_sync_state_realm_entity
    ON qb_sync_state (realm_id, entity_name);

CREATE TABLE qb_sync_runs (
    sync_run_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    realm_id TEXT NOT NULL REFERENCES quickbooks_connections(realm_id),
    entity_name TEXT NOT NULL,
    trigger_source quickbooks_sync_trigger_source NOT NULL,
    status quickbooks_sync_status NOT NULL DEFAULT 'RUNNING',
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at TIMESTAMPTZ NULL,
    records_fetched INTEGER NOT NULL DEFAULT 0,
    records_upserted INTEGER NOT NULL DEFAULT 0,
    records_deleted INTEGER NOT NULL DEFAULT 0,
    error TEXT NULL
);

CREATE INDEX ix_qb_sync_runs_realm_entity_started_at
    ON qb_sync_runs (realm_id, entity_name, started_at DESC);
