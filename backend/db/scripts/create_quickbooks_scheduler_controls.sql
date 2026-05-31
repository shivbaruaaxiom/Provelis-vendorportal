CREATE TABLE IF NOT EXISTS qb_scheduler_controls (
    scheduler_key TEXT PRIMARY KEY,
    paused BOOLEAN NOT NULL DEFAULT false,
    paused_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO qb_scheduler_controls (scheduler_key, paused)
VALUES ('hourly_sync', false)
ON CONFLICT (scheduler_key) DO NOTHING;
