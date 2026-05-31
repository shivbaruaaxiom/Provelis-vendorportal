-- Test-data cleanup for vendor invoices that are still in portal-only states.
-- Safe scope:
--   - status IN ('SUBMITTED', 'EXCEPTION')
--   - qb_bill_id IS NULL
--
-- What this script cleans:
--   - linked ticket attachments/messages/tickets for those invoices
--   - optional notifications tied to those invoices/tickets, if the table exists
--   - vendor invoice files
--   - vendor invoice lines
--   - vendor invoices
--
-- What this script does NOT touch:
--   - QuickBooks-created invoices / bills
--   - PO tables
--   - QB bill rows
--
-- Recommended usage:
--   1. Review the preview SELECT at the bottom of the target CTE.
--   2. Add an extra vendor/invoice filter before running in shared environments.
--   3. Run inside an explicit transaction first and inspect the DELETE counts.
--
-- Example:
--   BEGIN;
--   \i backend/db/scripts/cleanup_submitted_exception_vendor_invoices.sql
--   ROLLBACK;  -- or COMMIT once verified

BEGIN;

CREATE TEMP TABLE tmp_target_vendor_invoices AS
SELECT
    vi.invoice_id,
    vi.vendor_id,
    vi.vendor_invoice_number,
    vi.status::text AS status,
    vi.invoice_month,
    vi.qb_bill_id
FROM vendor_invoices vi
WHERE vi.status::text IN ('SUBMITTED', 'EXCEPTION')
  AND vi.qb_bill_id IS NULL
  AND NOT EXISTS (
      SELECT 1
      FROM qb_bills qb
      WHERE qb.invoice_id = vi.invoice_id
  );

-- Optional safety filter examples. Uncomment exactly one if needed.
-- DELETE FROM tmp_target_vendor_invoices
-- WHERE vendor_id <> '00000000-0000-0000-0000-000000000000'::uuid;

-- DELETE FROM tmp_target_vendor_invoices
-- WHERE invoice_id NOT IN (
--   '00000000-0000-0000-0000-000000000000'::uuid,
--   '11111111-1111-1111-1111-111111111111'::uuid
-- );

-- Preview the invoices that will be removed.
TABLE tmp_target_vendor_invoices;

CREATE TEMP TABLE tmp_target_tickets AS
SELECT t.ticket_id
FROM tickets t
JOIN tmp_target_vendor_invoices vi
  ON vi.invoice_id = t.linked_invoice_id;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_name = 'notifications'
    ) THEN
        DELETE FROM notifications n
        WHERE (
            n.entity_type = 'invoice'
            AND n.entity_id IN (
                SELECT invoice_id::text
                FROM tmp_target_vendor_invoices
            )
        )
        OR (
            n.entity_type = 'ticket'
            AND n.entity_id IN (
                SELECT ticket_id::text
                FROM tmp_target_tickets
            )
        );
    END IF;
END $$;

DELETE FROM ticket_attachments ta
WHERE ta.ticket_id IN (
    SELECT ticket_id
    FROM tmp_target_tickets
);

DELETE FROM ticket_messages tm
WHERE tm.ticket_id IN (
    SELECT ticket_id
    FROM tmp_target_tickets
);

DELETE FROM tickets t
WHERE t.ticket_id IN (
    SELECT ticket_id
    FROM tmp_target_tickets
);

DELETE FROM vendor_invoice_files vif
WHERE vif.invoice_id IN (
    SELECT invoice_id
    FROM tmp_target_vendor_invoices
);

DELETE FROM vendor_invoice_lines vil
WHERE vil.invoice_id IN (
    SELECT invoice_id
    FROM tmp_target_vendor_invoices
);

DELETE FROM vendor_invoices vi
WHERE vi.invoice_id IN (
    SELECT invoice_id
    FROM tmp_target_vendor_invoices
);

-- Leave the transaction open for explicit COMMIT / ROLLBACK by the operator.
