-- Track which expiry-reminder threshold has already been sent for each compliance
-- document, so the scheduled expiry-alert job does not notify vendors repeatedly.
--
-- Run once against the portal database:
--   psql -d vendor_portal -f alter_vendor_compliance_documents_add_expiry_reminder_tracking.sql

ALTER TABLE public.vendor_compliance_documents
    ADD COLUMN IF NOT EXISTS expiry_reminder_stage integer,
    ADD COLUMN IF NOT EXISTS expiry_reminder_for_date date;
