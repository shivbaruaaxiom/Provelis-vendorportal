-- =============================================================================
-- ACA e-signature module — table provisioning for the shared vendor_portal DB
-- =============================================================================
-- Additive only. Every statement is IF NOT EXISTS / ON CONFLICT DO NOTHING and
-- every object is uniquely "aca_"-prefixed, so this script cannot alter or touch
-- any existing portal table (verified: zero name collisions). Fully reversible
-- via DROP TABLE aca_* CASCADE + DROP SEQUENCE aca_ssa_seq.
--
-- This mirrors exactly what frontend/lib/aca/db.ts builds at runtime via its
-- ensure*Table() helpers (which use the same IF NOT EXISTS guards), so running
-- this script up-front and letting db.ts run later are equivalent / idempotent.
--
-- Ordering matters: aca_supplier_submissions must exist before the two tables
-- that FK-reference it (aca_amendment_requests, aca_agreement_revisions).
-- =============================================================================

BEGIN;

-- ── SSA number sequence ──────────────────────────────────────────────────────
CREATE SEQUENCE IF NOT EXISTS aca_ssa_seq START 332;

-- ── Core agreement records ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS aca_supplier_submissions (
  id                      SERIAL PRIMARY KEY,
  submitted_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  company_name            TEXT NOT NULL,
  state_of_inc            TEXT NOT NULL,
  fein                    TEXT NOT NULL,
  date_of_inc             TEXT NOT NULL,
  address_line1           TEXT NOT NULL DEFAULT '',
  address_line2           TEXT,
  city                    TEXT NOT NULL DEFAULT '',
  address_state           TEXT NOT NULL DEFAULT '',
  zip                     TEXT NOT NULL DEFAULT '',
  ssa_number              TEXT,
  seq_num                 INTEGER,
  signatory_name          TEXT NOT NULL,
  signatory_title         TEXT NOT NULL,
  signatory_email         TEXT NOT NULL,
  document_id             TEXT,
  status                  TEXT NOT NULL DEFAULT 'pending',
  completed_at            TIMESTAMPTZ,
  pdf_data                BYTEA,
  pdf_filename            TEXT,
  -- signing token (issued after form submit, consumed on signature)
  signing_token           TEXT,
  signing_token_used_at   TIMESTAMPTZ,
  signing_token_hash      TEXT,
  -- ESIGN / UETA compliance evidence
  consent_given           BOOLEAN     NOT NULL DEFAULT FALSE,
  consent_text_exact      TEXT,
  consented_at            TIMESTAMPTZ,
  signer_ip               TEXT,
  signer_user_agent       TEXT,
  invite_token_id         INTEGER,
  signing_session_id      TEXT,
  signed_at               TIMESTAMPTZ,
  document_sha256_hash    TEXT,
  document_byte_size      INTEGER,
  finalized_at            TIMESTAMPTZ,
  document_version        INTEGER     NOT NULL DEFAULT 1,
  is_finalized            BOOLEAN     NOT NULL DEFAULT FALSE,
  supplier_signature_png  BYTEA,
  signature_mode          TEXT,
  amendment_docx          BYTEA,
  amendment_docx_filename TEXT,
  template_id             INTEGER,
  metadata                JSONB       NOT NULL DEFAULT '{}'::jsonb,
  -- vendor-portal integration (nullable, no cross-pool FK; enforced in app logic)
  vendor_id               UUID,   -- portal vendors.vendor_id
  compliance_document_id  UUID    -- set by P4 handoff; "already linked" guard
);

CREATE INDEX IF NOT EXISTS aca_supplier_submissions_signing_token_hash_idx
  ON aca_supplier_submissions(signing_token_hash);
CREATE INDEX IF NOT EXISTS aca_supplier_submissions_template_id_idx
  ON aca_supplier_submissions(template_id) WHERE template_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS aca_supplier_submissions_vendor_id_idx
  ON aca_supplier_submissions(vendor_id) WHERE vendor_id IS NOT NULL;

-- ── Append-only hash-chained audit log ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS aca_agreement_audit_events (
  id                     SERIAL      PRIMARY KEY,
  agreement_id           INTEGER,
  invite_id              INTEGER,
  event_type             TEXT        NOT NULL,
  actor_email            TEXT,
  actor_role             TEXT,
  ip_address             TEXT,
  user_agent             TEXT,
  event_timestamp        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  event_metadata         JSONB,
  previous_event_hash    TEXT,
  event_hash             TEXT        NOT NULL,
  hash_algorithm_version INTEGER     NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS aca_audit_events_agreement_id_idx
  ON aca_agreement_audit_events(agreement_id);
CREATE INDEX IF NOT EXISTS aca_audit_events_invite_id_idx
  ON aca_agreement_audit_events(invite_id);

-- ── One-time invite links ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS aca_supplier_invites (
  id               SERIAL PRIMARY KEY,
  token            TEXT UNIQUE NOT NULL,
  email            TEXT NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  used_at          TIMESTAMPTZ,
  token_hash       TEXT,
  created_by_email TEXT,
  revoked_at       TIMESTAMPTZ,
  revoked_by_email TEXT,
  template_id      INTEGER,
  vendor_id        UUID    -- portal vendors.vendor_id (stamped at invite creation)
);

CREATE INDEX IF NOT EXISTS aca_supplier_invites_token_hash_idx
  ON aca_supplier_invites(token_hash);
CREATE INDEX IF NOT EXISTS aca_supplier_invites_template_id_idx
  ON aca_supplier_invites(template_id) WHERE template_id IS NOT NULL;

-- ── Staff allowlist (VESTIGIAL) ──────────────────────────────────────────────
-- Superseded by the portal's InternalUser gate in P2; kept only so db.ts's
-- ensure helper stays idempotent. Safe to drop once auth rewiring lands.
CREATE TABLE IF NOT EXISTS aca_staff_allowlist (
  id        SERIAL PRIMARY KEY,
  email     TEXT UNIQUE NOT NULL,
  added_by  TEXT,
  added_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS aca_staff_allowlist_email_idx
  ON aca_staff_allowlist(LOWER(email));
INSERT INTO aca_staff_allowlist (email, added_by) VALUES
  ('shiv.barua@axiomglobal.com',   'system'),
  ('raman.sharma@axiomglobal.com', 'system'),
  ('mohit.arora@axiomglobal.com',  'system'),
  ('priya.arora@axiomglobal.com',  'system'),
  ('jeff.go@axiomglobal.com',      'system')
ON CONFLICT (email) DO NOTHING;

-- ── Custom agreement templates (Part B) ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS aca_agreement_templates (
  id            SERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  description   TEXT,
  docx_data     BYTEA NOT NULL,
  docx_filename TEXT NOT NULL,
  fields        JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by    TEXT,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── Supplier-initiated amendment requests ────────────────────────────────────
CREATE TABLE IF NOT EXISTS aca_amendment_requests (
  id               SERIAL PRIMARY KEY,
  submission_id    INTEGER NOT NULL REFERENCES aca_supplier_submissions(id),
  signatory_email  TEXT NOT NULL,
  company_name     TEXT NOT NULL,
  ssa_number       TEXT NOT NULL,
  amendment_notes  TEXT NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── Versioned DOCX revisions (amendment history) ─────────────────────────────
CREATE TABLE IF NOT EXISTS aca_agreement_revisions (
  id                   SERIAL PRIMARY KEY,
  agreement_id         INTEGER NOT NULL REFERENCES aca_supplier_submissions(id),
  version_number       INTEGER NOT NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  uploaded_by_email    TEXT,
  docx_data            BYTEA NOT NULL,
  docx_filename        TEXT NOT NULL,
  amendment_request_id INTEGER,
  UNIQUE (agreement_id, version_number)
);
CREATE INDEX IF NOT EXISTS aca_agreement_revisions_agreement_id_idx
  ON aca_agreement_revisions(agreement_id);

COMMIT;

-- Verification (run after COMMIT):
--   SELECT tablename FROM pg_tables WHERE tablename LIKE 'aca_%' ORDER BY 1;
--   -- expect 7 tables; plus: SELECT 1 FROM pg_sequences WHERE sequencename='aca_ssa_seq';
