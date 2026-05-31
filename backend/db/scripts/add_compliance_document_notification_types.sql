-- Add compliance-document notification types to the notifications.notification_type enum.
--
-- Run once against the portal database:
--   psql -d vendor_portal -f add_compliance_document_notification_types.sql

DO $$
DECLARE
    enum_type_name text;
    notification_type text;
BEGIN
    SELECT udt_name INTO enum_type_name
    FROM information_schema.columns
    WHERE table_name = 'notifications'
      AND column_name = 'notification_type';

    IF enum_type_name IS NULL THEN
        RAISE NOTICE 'notifications.notification_type column not found - skipping.';
        RETURN;
    END IF;

    FOREACH notification_type IN ARRAY ARRAY[
        'COMPLIANCE_DOCUMENT_PENDING_REVIEW',
        'COMPLIANCE_DOCUMENT_REPLACEMENT_PENDING_REVIEW',
        'COMPLIANCE_DOCUMENT_APPROVED',
        'COMPLIANCE_DOCUMENT_REJECTED'
    ]
    LOOP
        EXECUTE format(
            'ALTER TYPE %I ADD VALUE IF NOT EXISTS %L',
            enum_type_name,
            notification_type
        );
    END LOOP;

    RAISE NOTICE 'Compliance document notification types added or already present in enum %.',
        enum_type_name;
END $$;
