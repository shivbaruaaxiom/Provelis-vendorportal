ALTER TABLE qb_purchase_orders
    ADD COLUMN IF NOT EXISTS qb_sync_token TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_total_amount NUMERIC(14, 2) NULL,
    ADD COLUMN IF NOT EXISTS qb_po_status TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_expected_date DATE NULL,
    ADD COLUMN IF NOT EXISTS qb_private_note TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_vendor_ref TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_vendor_addr_json TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_ship_addr_json TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_created_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS qb_last_updated_at TIMESTAMPTZ NULL;

ALTER TABLE qb_po_lines
    ADD COLUMN IF NOT EXISTS qb_line_num INTEGER NULL,
    ADD COLUMN IF NOT EXISTS qb_line_amount NUMERIC(14, 2) NULL,
    ADD COLUMN IF NOT EXISTS qb_description TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_detail_type TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_item_ref TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_tax_code_ref TEXT NULL;

ALTER TABLE qb_po_lines
    ALTER COLUMN candidate_name_snapshot DROP NOT NULL,
    ALTER COLUMN week_start DROP NOT NULL,
    ALTER COLUMN week_end DROP NOT NULL,
    ALTER COLUMN hours_authorized DROP NOT NULL,
    ALTER COLUMN pay_rate DROP NOT NULL,
    ALTER COLUMN expected_amount DROP NOT NULL,
    ALTER COLUMN remaining_amount DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_qb_po_lines_po_id_line_num
    ON qb_po_lines (qb_po_id, qb_line_num)
    WHERE qb_line_num IS NOT NULL;
