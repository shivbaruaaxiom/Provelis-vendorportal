-- Add INVOICE_APPROVED to the notification_type enum.
-- This is required for vendor notifications after Axiom approves an invoice.
--
-- Run once against the portal database:
--   psql -d vendor_portal -f add_invoice_approved_notification_type.sql

DO $$
DECLARE
    enum_type_name text;
BEGIN
    SELECT udt_name INTO enum_type_name
    FROM information_schema.columns
    WHERE table_name = 'notifications'
      AND column_name = 'notification_type';

    IF enum_type_name IS NULL THEN
        RAISE NOTICE 'notifications.notification_type column not found - skipping.';
        RETURN;
    END IF;

    EXECUTE format(
        'ALTER TYPE %I ADD VALUE IF NOT EXISTS %L',
        enum_type_name,
        'INVOICE_APPROVED'
    );

    RAISE NOTICE 'INVOICE_APPROVED added (or already present) in enum %.', enum_type_name;
END $$;
