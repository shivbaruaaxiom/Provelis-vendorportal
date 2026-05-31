ALTER TABLE public.tickets
    ADD COLUMN IF NOT EXISTS closed_by_user_id uuid,
    ADD COLUMN IF NOT EXISTS closed_by_user_type text,
    ADD COLUMN IF NOT EXISTS reopened_at timestamp with time zone,
    ADD COLUMN IF NOT EXISTS reopened_by_user_id uuid,
    ADD COLUMN IF NOT EXISTS reopened_by_user_type text,
    ADD COLUMN IF NOT EXISTS reopened_count integer NOT NULL DEFAULT 0;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'tickets_closed_by_user_type_check'
    ) THEN
        ALTER TABLE public.tickets
            ADD CONSTRAINT tickets_closed_by_user_type_check
            CHECK (
                closed_by_user_type IN ('VENDOR', 'INTERNAL', 'SYSTEM')
                OR closed_by_user_type IS NULL
            );
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'tickets_reopened_by_user_type_check'
    ) THEN
        ALTER TABLE public.tickets
            ADD CONSTRAINT tickets_reopened_by_user_type_check
            CHECK (
                reopened_by_user_type IN ('VENDOR', 'INTERNAL', 'SYSTEM')
                OR reopened_by_user_type IS NULL
            );
    END IF;
END $$;

ALTER TABLE public.ticket_events
    ADD COLUMN IF NOT EXISTS actor_display_name text,
    ADD COLUMN IF NOT EXISTS field_name text,
    ADD COLUMN IF NOT EXISTS summary text,
    ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_ticket_events_ticket_created_desc
    ON public.ticket_events (ticket_id, created_at DESC);
