-- Mirror the QuickBooks Vendor BillAddr onto our vendors table so the portal can
-- display the current bill-to address and let vendors request changes to it.
-- These are kept in sync from QuickBooks (source of truth) during vendor sync.
--
-- Run once against the portal database:
--   psql -d vendor_portal -f alter_vendors_add_bill_address_fields.sql

ALTER TABLE public.vendors
    ADD COLUMN IF NOT EXISTS qb_bill_addr_line1 text,
    ADD COLUMN IF NOT EXISTS qb_bill_addr_line2 text,
    ADD COLUMN IF NOT EXISTS qb_bill_addr_city text,
    ADD COLUMN IF NOT EXISTS qb_bill_addr_country_sub_division_code text,
    ADD COLUMN IF NOT EXISTS qb_bill_addr_postal_code text,
    ADD COLUMN IF NOT EXISTS qb_bill_addr_country text;
