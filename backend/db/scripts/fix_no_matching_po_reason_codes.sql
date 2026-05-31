BEGIN;

CREATE TEMP TABLE tmp_invoices_without_matching_po AS
SELECT DISTINCT
    vi.invoice_id
FROM vendor_invoices vi
JOIN vendor_invoice_lines vil
    ON vil.invoice_id = vi.invoice_id
LEFT JOIN qb_po_lines po
    ON po.vendor_id = vi.vendor_id
   AND po.week_start = vil.week_start
   AND po.week_end = vil.week_end
   AND (
        (po.worker_id IS NOT NULL AND vil.worker_id IS NOT NULL AND po.worker_id = vil.worker_id)
        OR (
            po.external_worker_id IS NOT NULL
            AND vil.external_worker_id IS NOT NULL
            AND po.external_worker_id = vil.external_worker_id
        )
   )
WHERE vil.match_reason_code = 'DUPLICATE_BILLING_PERIOD'
  AND po.qb_po_line_id IS NULL;

SELECT invoice_id
FROM tmp_invoices_without_matching_po
ORDER BY invoice_id;

UPDATE vendor_invoice_lines vil
SET match_status = 'NO_PO_LINE',
    match_reason_code = 'NO_MATCHING_PO_LINE',
    updated_at = now()
FROM vendor_invoices vi
LEFT JOIN qb_po_lines po
    ON po.vendor_id = vi.vendor_id
   AND po.week_start = vil.week_start
   AND po.week_end = vil.week_end
   AND (
        (po.worker_id IS NOT NULL AND vil.worker_id IS NOT NULL AND po.worker_id = vil.worker_id)
        OR (
            po.external_worker_id IS NOT NULL
            AND vil.external_worker_id IS NOT NULL
            AND po.external_worker_id = vil.external_worker_id
        )
   )
WHERE vil.invoice_id = vi.invoice_id
  AND vil.match_reason_code = 'DUPLICATE_BILLING_PERIOD'
  AND po.qb_po_line_id IS NULL;

UPDATE ticket_messages tm
SET message_text = 'Invoice validation failed. The selected billing period could not be validated for this worker. Please review the invoice and resubmit, or contact support through this ticket. Please correct this same invoice and resubmit it.',
    updated_at = now()
FROM tickets t
WHERE tm.ticket_id = t.ticket_id
  AND t.linked_invoice_id IN (SELECT invoice_id FROM tmp_invoices_without_matching_po)
  AND tm.sender_type = 'SYSTEM'
  AND tm.is_visible_to_vendor = true
  AND tm.message_text LIKE 'Invoice validation failed.%';

COMMIT;
