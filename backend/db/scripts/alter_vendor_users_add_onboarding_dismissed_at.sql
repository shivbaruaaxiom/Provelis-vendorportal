-- Track when a vendor user dismisses the "Getting started" onboarding checklist
-- so it is not shown again for that user. Individual step completion is derived
-- from live state (compliance documents, submitted invoices, synced workers).
--
-- Run once against the portal database:
--   psql -d vendor_portal -f alter_vendor_users_add_onboarding_dismissed_at.sql

ALTER TABLE public.vendor_users
    ADD COLUMN IF NOT EXISTS onboarding_dismissed_at timestamp with time zone;
