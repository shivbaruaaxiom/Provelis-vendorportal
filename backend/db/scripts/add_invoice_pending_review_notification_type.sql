-- Add INVOICE_PENDING_REVIEW to the notification_type enum.
-- This is required for the invoice review red-dot indicator on the Axiom sidebar.
--
-- Run once against the portal database:
--   psql -d vendor_portal -f add_invoice_pending_review_notification_type.sql

DO $$
DECLARE
    enum_type_name text;
BEGIN
    -- Discover the enum type name from the column definition.
    SELECT udt_name INTO enum_type_name
    FROM information_schema.columns
    WHERE table_name = 'notifications'
      AND column_name = 'notification_type';

    IF enum_type_name IS NULL THEN
        RAISE NOTICE 'notifications.notification_type column not found — skipping.';
        RETURN;
    END IF;

    -- ADD VALUE IF NOT EXISTS is safe to re-run.
    EXECUTE format(
        'ALTER TYPE %I ADD VALUE IF NOT EXISTS %L',
        enum_type_name,
        'INVOICE_PENDING_REVIEW'
    );

    RAISE NOTICE 'INVOICE_PENDING_REVIEW added (or already present) in enum %.', enum_type_name;
END $$;
