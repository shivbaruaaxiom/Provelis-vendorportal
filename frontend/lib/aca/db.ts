import { Pool } from "pg";
import { createHash, timingSafeEqual } from "crypto";
import type { AuditEventType } from "./audit";

// C-2: One-way hash for signing tokens before they hit the database. Mirrors
// the aca_supplier_invites.token_hash pattern (M-6). Same input → same hex output
// → indexable for equality lookups; the plaintext token is never persisted.
// 64-hex-char tokens stay 64-hex-char hashes after SHA-256, so column length
// constraints and downstream comparisons are unchanged.
function hashSigningToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

// Lightweight liveness check for /api/health and any future readiness probe.
// Runs SELECT 1 — no DDL, no table assumptions — so it stays cheap even if the
// schema is mid-migration. Surfaces a connectivity / TLS / credentials problem
// without burning a real query against business tables.
export async function pingDatabase(): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const db = getPool();
    await db.query("SELECT 1");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

let pool: Pool | null = null;

function getPool(): Pool {
  if (!pool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    // Skip SSL only for localhost/loopback connections (developer machines
    // running a plain docker postgres for tests). Every other URL — including
    // every Azure deployment — still negotiates TLS as before. C-3 in the
    // improvements doc tracks tightening rejectUnauthorized to true once the
    // Azure CA bundle is wired up.
    const isLocal = /(^|@)(localhost|127\.0\.0\.1|\[::1\])(:|\/)/.test(url);
    // Schema the aca_* tables live in. Unset/"public" = current behavior; set
    // ACA_DB_SCHEMA=vendor_portal for the nexus-core migration so unqualified
    // table names resolve to vendor_portal first, then public.
    const schema = process.env.ACA_DB_SCHEMA?.trim();
    pool = new Pool({
      connectionString: url,
      ssl: isLocal ? false : { rejectUnauthorized: false },
      // Set the connection search_path when a non-public schema is configured.
      ...(schema && schema !== "public" ? { options: `-c search_path=${schema},public` } : {}),
      // ACA shares the portal's Azure Postgres with FastAPI's own pool. Azure
      // Postgres connection limits are low, so cap this pool small to avoid
      // starving the backend. The ACA module is low-traffic (occasional signing
      // events), so a handful of connections is plenty.
      max: 4,
      // L-111: Set a 5-second connection-acquisition timeout. The default is 0 (wait
      // forever). Under pool exhaustion (all 10 connections busy — e.g. during concurrent
      // DDL migrations per M-14 holding schema locks), route handlers would previously queue
      // indefinitely and only fail when Azure App Service's 30 s request timeout fires,
      // producing a generic gateway error with no JSON body and no log entry. With this
      // setting, db.query() throws after 5 s, triggering the existing route-level error
      // handlers (L-84, L-85, M-18, M-21) to return a proper JSON 500 with contact guidance.
      connectionTimeoutMillis: 5000,
    });
    // M-26: Attach an error handler to the Pool so idle-client errors don't crash
    // the process. Without this listener, node-postgres re-emits idle client errors
    // on the Pool instance; Node.js treats an unhandled 'error' event as an uncaught
    // exception and terminates the process — taking down all in-flight requests and
    // causing a brief service outage until Azure App Service restarts the instance.
    pool.on('error', (err) => {
      console.error('[db] Idle pool client error — connection may have dropped:', err);
    });
  }
  return pool;
}

export async function ensureTable() {
  const db = getPool();
  await db.query(`CREATE SEQUENCE IF NOT EXISTS aca_ssa_seq START 332`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS aca_supplier_submissions (
      id              SERIAL PRIMARY KEY,
      submitted_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      company_name    TEXT NOT NULL,
      state_of_inc    TEXT NOT NULL,
      fein            TEXT NOT NULL,
      date_of_inc     TEXT NOT NULL,
      address_line1   TEXT NOT NULL DEFAULT '',
      address_line2   TEXT,
      city            TEXT NOT NULL DEFAULT '',
      address_state   TEXT NOT NULL DEFAULT '',
      zip             TEXT NOT NULL DEFAULT '',
      ssa_number      TEXT,
      seq_num         INTEGER,
      signatory_name  TEXT NOT NULL,
      signatory_title TEXT NOT NULL,
      signatory_email TEXT NOT NULL,
      document_id     TEXT,
      status          TEXT NOT NULL DEFAULT 'pending',
      completed_at    TIMESTAMPTZ,
      pdf_data        BYTEA,
      pdf_filename    TEXT
    )
  `);
  // Migrate existing tables
  await db.query(`
    ALTER TABLE aca_supplier_submissions
      ADD COLUMN IF NOT EXISTS address_line1 TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS address_line2 TEXT,
      ADD COLUMN IF NOT EXISTS city TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS address_state TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS zip TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS ssa_number TEXT,
      ADD COLUMN IF NOT EXISTS seq_num INTEGER,
      ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS pdf_data BYTEA,
      ADD COLUMN IF NOT EXISTS pdf_filename TEXT
  `);
  // Signing token — issued after form submission, consumed on signature.
  // C-2: signing_token_hash is the new primary lookup; signing_token (plaintext)
  // is retained as a nullable column only so existing rows can be backfilled in
  // the migration below. After the backfill it is always NULL on new writes.
  await db.query(`
    ALTER TABLE aca_supplier_submissions
      ADD COLUMN IF NOT EXISTS signing_token         TEXT,
      ADD COLUMN IF NOT EXISTS signing_token_used_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS signing_token_hash    TEXT
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS aca_supplier_submissions_signing_token_hash_idx
      ON aca_supplier_submissions(signing_token_hash)
  `);
  // C-2 backfill: any row that still carries a plaintext signing_token gets
  // its SHA-256 written to signing_token_hash, then the plaintext is nulled
  // out. The WHERE clause makes the operation idempotent — once every row
  // has been migrated the SELECT below returns 0 rows on every subsequent
  // ensureTable() call. Hashing happens in Node (no pgcrypto dependency).
  const stale = await db.query(
    `SELECT id, signing_token FROM aca_supplier_submissions
       WHERE signing_token IS NOT NULL AND signing_token_hash IS NULL`
  );
  for (const row of stale.rows) {
    await db.query(
      `UPDATE aca_supplier_submissions
         SET signing_token_hash = $1, signing_token = NULL
       WHERE id = $2`,
      [hashSigningToken(row.signing_token as string), row.id as number]
    );
  }
  // New ESIGN compliance columns
  await db.query(`
    ALTER TABLE aca_supplier_submissions
      ADD COLUMN IF NOT EXISTS consent_given        BOOLEAN     NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS consent_text_exact   TEXT,
      ADD COLUMN IF NOT EXISTS consented_at         TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS signer_ip            TEXT,
      ADD COLUMN IF NOT EXISTS signer_user_agent    TEXT,
      ADD COLUMN IF NOT EXISTS invite_token_id      INTEGER,
      ADD COLUMN IF NOT EXISTS signing_session_id   TEXT,
      ADD COLUMN IF NOT EXISTS signed_at            TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS document_sha256_hash TEXT,
      ADD COLUMN IF NOT EXISTS document_byte_size   INTEGER,
      ADD COLUMN IF NOT EXISTS finalized_at         TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS document_version     INTEGER     NOT NULL DEFAULT 1,
      ADD COLUMN IF NOT EXISTS is_finalized         BOOLEAN     NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS supplier_signature_png BYTEA,
      ADD COLUMN IF NOT EXISTS signature_mode       TEXT,
      ADD COLUMN IF NOT EXISTS amendment_docx       BYTEA,
      ADD COLUMN IF NOT EXISTS amendment_docx_filename TEXT,
      ADD COLUMN IF NOT EXISTS template_id          INTEGER,
      ADD COLUMN IF NOT EXISTS metadata             JSONB NOT NULL DEFAULT '{}'::jsonb
  `);
  // Vendor-portal integration columns. vendor_id ties a signing to the portal's
  // vendors.vendor_id so a logged-in vendor can see "my agreements" and so the
  // post-finalize compliance handoff knows which vendor to credit. Nullable and
  // no cross-pool FK (the vendors table lives behind FastAPI's pool) — the link
  // is enforced in app logic. Legacy email-only signings leave it NULL and
  // behave exactly as before. compliance_document_id is written by the handoff
  // (P4) and doubles as the "already linked" idempotency guard.
  await db.query(`
    ALTER TABLE aca_supplier_submissions
      ADD COLUMN IF NOT EXISTS vendor_id              UUID,
      ADD COLUMN IF NOT EXISTS compliance_document_id UUID
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS aca_supplier_submissions_vendor_id_idx
      ON aca_supplier_submissions(vendor_id)
      WHERE vendor_id IS NOT NULL
  `);
  // Index on the template_id FK so countTemplateReferences and any future
  // "submissions by template" queries don't full-scan the table.
  await db.query(`
    CREATE INDEX IF NOT EXISTS aca_supplier_submissions_template_id_idx
      ON aca_supplier_submissions(template_id)
      WHERE template_id IS NOT NULL
  `);
  // NOTE: aca_supplier_invites token_hash migration lives in ensureInvitesTable() where
  // the parent table is guaranteed to exist first. Removed from here to fix M-17.
  await db.query(`
    CREATE TABLE IF NOT EXISTS aca_agreement_audit_events (
      id                   SERIAL      PRIMARY KEY,
      agreement_id         INTEGER,
      invite_id            INTEGER,
      event_type           TEXT        NOT NULL,
      actor_email          TEXT,
      actor_role           TEXT,
      ip_address           TEXT,
      user_agent           TEXT,
      event_timestamp      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      event_metadata       JSONB,
      previous_event_hash  TEXT,
      event_hash           TEXT        NOT NULL
    )
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS audit_events_agreement_id_idx
      ON aca_agreement_audit_events(agreement_id)
  `);
  // L-20: Index invite_id for efficient getLastAuditEventHashByInviteId lookups —
  // without this every invite-creation call performs a full table scan on audit events.
  await db.query(`
    CREATE INDEX IF NOT EXISTS audit_events_invite_id_idx
      ON aca_agreement_audit_events(invite_id)
  `);
  // M-20: Track hash algorithm version so verification tooling can apply the correct
  // computation per event. Existing rows receive DEFAULT 1 (old broken algorithm that
  // excluded metadata content). All new logAuditEvent calls insert version 2 (correct
  // recursive deep-sort algorithm that includes all metadata fields).
  await db.query(`
    ALTER TABLE aca_agreement_audit_events
      ADD COLUMN IF NOT EXISTS hash_algorithm_version INTEGER NOT NULL DEFAULT 1
  `);
}

export interface SubmissionRow {
  companyName: string;
  stateOfIncorporation: string;
  fein: string;
  dateOfIncorporation: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  addressState: string;
  zip: string;
  ssaNumber: string;
  seqNum: number;
  signatoryName: string;
  signatoryTitle: string;
  signatoryEmail: string;
  // L-83: documentId removed — legacy BoldSign/DocuSeal field with no active callers since
  // run 14. The document_id TEXT column still exists in the DB schema and receives NULL by
  // default; remove it from the DB via schema migration once M-14 (migration tooling) is done.
  inviteTokenId?: number;
  // Part B: when an invite carries a custom template, the resulting submission
  // remembers which template it used and stores the supplier-provided values
  // (including the dedicated columns above, redundantly, so the dashboard works
  // without reading JSONB). Both are null/empty for legacy hard-coded-SSA flow.
  templateId?: number | null;
  metadata?: Record<string, string | number | null> | null;
  // Portal vendor this submission belongs to (propagated from the invite).
  // Null for legacy email-only flows. Scopes the vendor-facing "my agreements".
  vendorId?: string | null;
}

export interface SubmissionListItem {
  id: number;
  companyName: string;
  ssaNumber: string | null;
  signatoryName: string;
  signatoryEmail: string;
  status: string;
  submittedAt: Date;
  completedAt: Date | null;
  hasPdf: boolean;
}

export async function nextSsaNumber(): Promise<{ seqNum: number; ssaNumber: string }> {
  const db = getPool();
  const result = await db.query(`SELECT nextval('aca_ssa_seq') AS n`);
  // L-112: node-postgres maps PostgreSQL BIGINT columns as JavaScript strings by default
  // to avoid precision loss (JS numbers cannot represent all 64-bit integers). Using
  // `as number` was a TypeScript type annotation lie — the runtime value was always a
  // string like "332". All current usages worked by accident (String("332") is identical
  // to String(332)), but any arithmetic on seqNum (e.g. seqNum + 1) would silently produce
  // string concatenation ("3321") rather than addition (333). parseInt converts the string
  // to a true JavaScript integer; the sequence can never approach Number.MAX_SAFE_INTEGER
  // in this use case so parseInt is safe.
  const seqNum = parseInt(result.rows[0].n as string, 10);
  // L-120: Use getUTCFullYear() so the SSA year component matches the UTC calendar year
  // used by all other timestamps in the system (PostgreSQL NOW(), .toISOString(), etc.).
  // getFullYear() returns the local-clock year; on a non-UTC server this could produce the
  // wrong year for signings that cross midnight UTC (e.g. 23:30 UTC-5 = 00:30 UTC next day).
  // Azure Linux instances default to UTC so behaviour is identical in production, but UTC
  // is the correct choice for consistency with signed_at and other stored timestamps.
  const year = new Date().getUTCFullYear();
  return { seqNum, ssaNumber: `${year}-${String(seqNum).padStart(4, "0")}` };
}

export async function insertSubmission(row: SubmissionRow): Promise<number> {
  const db = getPool();
  // L-83: document_id column omitted — it is a legacy BoldSign/DocuSeal field retained in
  // the DB schema for historical rows but has no active callers. Omitting it from the INSERT
  // causes the column to receive NULL (its natural default), which is already the effective
  // value for all rows inserted since run 14 when the BoldSign integration was removed.
  const result = await db.query(
    `INSERT INTO aca_supplier_submissions (
      company_name, state_of_inc, fein, date_of_inc,
      address_line1, address_line2, city, address_state, zip,
      ssa_number, seq_num,
      signatory_name, signatory_title, signatory_email,
      invite_token_id, template_id, metadata, vendor_id
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::jsonb, $18)
    RETURNING id`,
    [
      row.companyName, row.stateOfIncorporation, row.fein, row.dateOfIncorporation,
      row.addressLine1, row.addressLine2 || null, row.city, row.addressState, row.zip,
      row.ssaNumber, row.seqNum,
      row.signatoryName, row.signatoryTitle, row.signatoryEmail,
      row.inviteTokenId ?? null,
      row.templateId ?? null,
      JSON.stringify(row.metadata ?? {}),
      row.vendorId ?? null,
    ]
  );
  return result.rows[0].id as number;
}

// L-31: updateDocumentId, updateStatus, saveCompletedPdf removed — legacy BoldSign/DocuSeal
// integration functions with no active callers. They operated on the legacy document_id TEXT
// column and did not set is_finalized = TRUE, making them unsafe for re-introduction.
// Removed in run 14.

export async function getAllSubmissions(): Promise<SubmissionListItem[]> {
  const db = getPool();
  const result = await db.query(`
    SELECT id, company_name, ssa_number, signatory_name, signatory_email,
           status, submitted_at, completed_at,
           (pdf_data IS NOT NULL) AS has_pdf
    FROM aca_supplier_submissions
    ORDER BY company_name ASC, submitted_at DESC
  `);
  return result.rows.map((r) => ({
    id: r.id as number,
    companyName: r.company_name as string,
    ssaNumber: r.ssa_number as string | null,
    signatoryName: r.signatory_name as string,
    signatoryEmail: r.signatory_email as string,
    status: r.status as string,
    submittedAt: r.submitted_at as Date,
    completedAt: r.completed_at as Date | null,
    hasPdf: r.has_pdf as boolean,
  }));
}

// Vendor-scoped variant — ACA's first vendor_id-filtered query. Powers the
// logged-in vendor's "my agreements" list (frontend/app/vendor/agreements).
// Strictly scoped to the caller's vendor_id; legacy email-only submissions
// (vendor_id IS NULL) never appear here.
export async function getSubmissionsByVendor(vendorId: string): Promise<SubmissionListItem[]> {
  const db = getPool();
  const result = await db.query(
    `SELECT id, company_name, ssa_number, signatory_name, signatory_email,
            status, submitted_at, completed_at,
            (pdf_data IS NOT NULL) AS has_pdf
     FROM aca_supplier_submissions
     WHERE vendor_id = $1
     ORDER BY submitted_at DESC`,
    [vendorId]
  );
  return result.rows.map((r) => ({
    id: r.id as number,
    companyName: r.company_name as string,
    ssaNumber: r.ssa_number as string | null,
    signatoryName: r.signatory_name as string,
    signatoryEmail: r.signatory_email as string,
    status: r.status as string,
    submittedAt: r.submitted_at as Date,
    completedAt: r.completed_at as Date | null,
    hasPdf: r.has_pdf as boolean,
  }));
}

export interface SigningSubmission {
  id: number;
  companyName: string;
  stateOfIncorporation: string;
  fein: string;
  dateOfIncorporation: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  addressState: string;
  zip: string;
  ssaNumber: string;
  signatoryName: string;
  signatoryTitle: string;
  signatoryEmail: string;
  status: string;
  // M-19: include invite_token_id so the sign route can pass it as inviteId in audit events,
  // linking consent/signature/finalized events back to the originating invite.
  inviteTokenId: number | null;
  // When Axiom uploads a revised DOCX after an amendment request, it is stored here.
  // The sign page serves this buffer instead of regenerating from template.
  amendmentDocx: Buffer | null;
  amendmentDocxFilename: string | null;
  // Part B: when the submission was created from a custom template, the sign
  // page fills that template's DOCX bytes with these values instead of the
  // hard-coded fillTemplate path. Both null/empty for legacy SSA submissions.
  templateId: number | null;
  metadata: Record<string, string | number | null>;
  // Portal vendor that owns this signing — drives the post-finalize compliance
  // handoff (P4). Null for legacy email-only signings (no handoff).
  vendorId: string | null;
}

export async function getSubmissionForSigning(id: number): Promise<SigningSubmission | null> {
  const db = getPool();
  const result = await db.query(
    `SELECT id, company_name, state_of_inc, fein, date_of_inc,
            address_line1, address_line2, city, address_state, zip, ssa_number,
            signatory_name, signatory_title, signatory_email, status, invite_token_id,
            amendment_docx, amendment_docx_filename, template_id, metadata, vendor_id
     FROM aca_supplier_submissions WHERE id = $1`,
    [id]
  );
  if (!result.rows[0]) return null;
  const r = result.rows[0];
  return {
    id: r.id as number,
    companyName: r.company_name as string,
    stateOfIncorporation: r.state_of_inc as string,
    fein: r.fein as string,
    dateOfIncorporation: r.date_of_inc as string,
    addressLine1: r.address_line1 as string,
    addressLine2: r.address_line2 as string | null,
    city: r.city as string,
    addressState: r.address_state as string,
    zip: r.zip as string,
    ssaNumber: r.ssa_number as string,
    signatoryName: r.signatory_name as string,
    signatoryTitle: r.signatory_title as string,
    signatoryEmail: r.signatory_email as string,
    status: r.status as string,
    inviteTokenId: (r.invite_token_id as number | null) ?? null,
    amendmentDocx: r.amendment_docx as Buffer | null,
    amendmentDocxFilename: r.amendment_docx_filename as string | null,
    templateId: (r.template_id as number | null) ?? null,
    metadata: (r.metadata as Record<string, string | number | null>) ?? {},
    vendorId: (r.vendor_id as string | null) ?? null,
  };
}

// P4: record the portal compliance document the signed agreement was ingested
// as (set by the post-finalize handoff). Doubles as an "already linked" marker.
export async function setComplianceDocumentId(
  submissionId: number,
  complianceDocumentId: string | null
): Promise<void> {
  const db = getPool();
  await db.query(
    `UPDATE aca_supplier_submissions SET compliance_document_id = $2 WHERE id = $1`,
    [submissionId, complianceDocumentId]
  );
}

export async function storeAmendmentDocx(
  id: number,
  docxBuffer: Buffer,
  filename: string,
  newSigningToken: string
): Promise<void> {
  const db = getPool();
  // C-2: rotated signing token is hashed before storage; plaintext column is
  // nulled so a DB dump never exposes the new signing link.
  const tokenHash = hashSigningToken(newSigningToken);
  const result = await db.query(
    `UPDATE aca_supplier_submissions
       SET amendment_docx          = $1,
           amendment_docx_filename = $2,
           signing_token           = NULL,
           signing_token_hash      = $3,
           signing_token_used_at   = NULL,
           status                  = 'pending'
     WHERE id = $4 AND status = 'amendment_requested'`,
    [docxBuffer, filename, tokenHash, id]
  );
  if ((result.rowCount ?? 0) === 0) {
    throw new Error(
      `storeAmendmentDocx: no rows updated for id=${id} — submission may not be in amendment_requested status`
    );
  }
}

// L-31: saveSignedDocument removed — legacy function that set status='completed' without
// setting is_finalized = TRUE, creating an inconsistent state exploitable for a second signing
// pass via atomicConsumeSigningToken. No active callers confirmed. Removed in run 14.

export async function getPdf(id: number): Promise<{ data: Buffer; filename: string } | null> {
  const db = getPool();
  const result = await db.query(
    `SELECT pdf_data, pdf_filename, company_name, ssa_number
     FROM aca_supplier_submissions WHERE id = $1`,
    [id]
  );
  if (!result.rows[0]?.pdf_data) return null;
  const r = result.rows[0];
  return {
    data: r.pdf_data as Buffer,
    // L-45: Replace all non-alphanumeric characters (not just whitespace) with hyphens —
    // same fix as L-44 for the email attachment filename in sign/route.ts. This fallback
    // path is reached when pdf_filename is null (legacy records or edge cases). Characters
    // like / : * ? < > | in a company name can break Content-Disposition parsing and cause
    // "invalid filename" errors on Windows when the recipient tries to save the file.
    filename: (r.pdf_filename as string) ??
      `${r.ssa_number ?? "agreement"}-${(r.company_name as string).replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase()}.pdf`,
  };
}

// ── Signing tokens ────────────────────────────────────────────────────────────

// Rotates an active signing token in place — used by the supplier-facing
// /request-link/sign flow after we have verified that the requester's email
// matches the submission's signatoryEmail. The new hash replaces the old one
// atomically; the old token becomes invalid the moment this returns. Only
// allowed when the submission is in a "needs signature" state (pending or
// amendment_requested) and not yet finalized.
export async function rotateSigningToken(id: number, newToken: string): Promise<boolean> {
  const db = getPool();
  const tokenHash = hashSigningToken(newToken);
  const result = await db.query(
    `UPDATE aca_supplier_submissions
       SET signing_token_hash = $1, signing_token = NULL, signing_token_used_at = NULL
     WHERE id = $2
       AND is_finalized = FALSE
       AND status IN ('pending', 'amendment_requested')`,
    [tokenHash, id]
  );
  return (result.rowCount ?? 0) > 0;
}

export async function storeSigningToken(id: number, token: string): Promise<void> {
  const db = getPool();
  // C-2: persist only the SHA-256 hash of the token. The plaintext column is
  // explicitly nulled so a DB dump never exposes a usable signing token.
  const tokenHash = hashSigningToken(token);
  // L-101: Guard against overwriting an existing signing-token hash — the WHERE
  // clause includes AND signing_token_hash IS NULL so the UPDATE is a no-op
  // (0 rows) if a token was already issued for this submission.
  const result = await db.query(
    `UPDATE aca_supplier_submissions
       SET signing_token_hash = $1, signing_token = NULL
     WHERE id = $2 AND signing_token_hash IS NULL`,
    [tokenHash, id]
  );
  // L-58: Detect silent no-ops — same disambiguation as before, just keyed
  // on the new hash column.
  if ((result.rowCount ?? 0) === 0) {
    const check = await db.query(
      `SELECT signing_token_hash IS NOT NULL AS has_token FROM aca_supplier_submissions WHERE id = $1`,
      [id]
    );
    if (check.rows[0]?.has_token) {
      throw new Error(
        `storeSigningToken: UPDATE matched 0 rows for id=${id} — signing_token already set; ` +
        "second call to storeSigningToken on the same record is unexpected"
      );
    }
    throw new Error(
      `storeSigningToken: UPDATE matched 0 rows for id=${id} — submission row may have been deleted`
    );
  }
}

/**
 * Checks that the signing token matches and has not been consumed or finalized.
 * Used for page-render validation in app/sign/[id]/page.tsx only.
 * The actual signing flow uses atomicConsumeSigningToken (M-7) which atomically
 * marks the token used in a single UPDATE — this function must NOT be called
 * as a precursor to manual consumption.
 */
export async function validateSigningToken(
  id: number,
  token: string
): Promise<{ valid: boolean; reason?: string }> {
  const db = getPool();
  const result = await db.query(
    `SELECT signing_token_hash, signing_token_used_at, status, is_finalized
     FROM aca_supplier_submissions WHERE id = $1`,
    [id]
  );
  const row = result.rows[0];
  if (!row) return { valid: false, reason: "not_found" };
  if (row.is_finalized || row.status === "completed")
    return { valid: false, reason: "already_signed" };
  // C-2: hash the incoming token and compare against the stored hash. SHA-256
  // always produces 64 hex chars so the buffer-length pre-check is constant,
  // but kept for defensive parity with L-29.
  const inputHash = hashSigningToken(token);
  const storedBuf = Buffer.from(row.signing_token_hash ?? "");
  const inputBuf  = Buffer.from(inputHash);
  const tokenMatch =
    storedBuf.length === inputBuf.length &&
    timingSafeEqual(storedBuf, inputBuf);
  if (!row.signing_token_hash || !tokenMatch)
    return { valid: false, reason: "invalid_token" };
  // M-30: Distinguish the M-18 failure state from a genuinely completed agreement.
  // The is_finalized / status checks at the top of this function return "already_signed"
  // for any completed agreement. If we reach this point, is_finalized = FALSE and
  // status != 'completed' — so signing_token_used_at IS NOT NULL means the token was
  // atomically consumed by atomicConsumeSigningToken but finalization subsequently failed
  // (the M-18 try/catch scenario). Returning "token_already_used" caused page.tsx to show
  // "Agreement already signed — has been fully executed" which is false and provides no
  // remediation path. "token_consumed_signing_failed" maps to a contact-guidance UI.
  if (row.signing_token_used_at)
    return { valid: false, reason: "token_consumed_signing_failed" };
  return { valid: true };
}

// L-23: markSigningTokenUsed removed — it was dead code after the M-7 fix replaced
// the check-then-act pattern with atomicConsumeSigningToken. No callers remain.

/**
 * M-7: Atomically validates and consumes a signing token in a single UPDATE.
 * Eliminates the TOCTOU race between validateSigningToken and markSigningTokenUsed.
 * Returns { consumed: true } only when the UPDATE modifies exactly one row.
 */
export async function atomicConsumeSigningToken(
  id: number,
  token: string
): Promise<{ consumed: boolean; reason?: string }> {
  const db = getPool();
  // Pre-check for better error messages (already_signed vs invalid_token)
  const checkResult = await db.query(
    `SELECT is_finalized, status FROM aca_supplier_submissions WHERE id = $1`,
    [id]
  );
  const row = checkResult.rows[0];
  if (!row) return { consumed: false, reason: "not_found" };
  if (row.is_finalized || row.status === "completed")
    return { consumed: false, reason: "already_signed" };
  // Atomic claim: set signing_token_used_at only when the hashed token matches
  // and the row is unconsumed. L-100 (accepted): the SQL equality check is not
  // constant-time in the Node sense, but timing leakage on a 256-bit value is
  // computationally infeasible to exploit. C-2: we now compare against the
  // hashed column so the plaintext token never appears in the query.
  const tokenHash = hashSigningToken(token);
  const updateResult = await db.query(
    `UPDATE aca_supplier_submissions
       SET signing_token_used_at = NOW()
     WHERE id = $1
       AND signing_token_hash = $2
       AND signing_token_used_at IS NULL
       AND is_finalized = FALSE
     RETURNING id`,
    [id, tokenHash]
  );
  if (updateResult.rows.length === 0) {
    // L-49: Distinguish the failure reason — the pre-check above catches the common case,
    // but a concurrent finalization between the SELECT and this UPDATE can leave
    // is_finalized=TRUE or signing_token_used_at set, causing the UPDATE to match 0 rows.
    // Without this re-check the function would return "invalid_token" for an already-signed
    // agreement, causing the sign route to return 403 instead of 409 and confusing the supplier.
    const recheckResult = await db.query(
      `SELECT is_finalized, status, signing_token_used_at
       FROM aca_supplier_submissions WHERE id = $1`,
      [id]
    );
    const recheck = recheckResult.rows[0];
    if (!recheck) return { consumed: false, reason: "not_found" };
    if (recheck.is_finalized || recheck.status === "completed") {
      return { consumed: false, reason: "already_signed" };
    }
    // L-87: Distinguish the M-18 failure scenario — token was consumed (signing_token_used_at
    // set) but is_finalized is FALSE, meaning a prior signing attempt failed after token
    // consumption but before finalization. Returning "already_signed" is incorrect here (the
    // agreement was never completed) and causes the sign route to tell the supplier "Already
    // signed" when they should be directed to contact Axiom for a link reset.
    if (recheck.signing_token_used_at) {
      return { consumed: false, reason: "token_consumed_signing_failed" };
    }
    return { consumed: false, reason: "invalid_token" };
  }
  return { consumed: true };
}

// ── Supplier invites ──────────────────────────────────────────────────────────

export async function ensureInvitesTable() {
  const db = getPool();
  await db.query(`
    CREATE TABLE IF NOT EXISTS aca_supplier_invites (
      id         SERIAL PRIMARY KEY,
      token      TEXT UNIQUE NOT NULL,
      email      TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      used_at    TIMESTAMPTZ
    )
  `);
  await db.query(`
    ALTER TABLE aca_supplier_invites
      ADD COLUMN IF NOT EXISTS token_hash TEXT,
      ADD COLUMN IF NOT EXISTS created_by_email TEXT,
      ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS revoked_by_email TEXT,
      ADD COLUMN IF NOT EXISTS template_id INTEGER,
      ADD COLUMN IF NOT EXISTS vendor_id UUID
  `);
  // L-18 / L-94: Index on token_hash pre-created in anticipation of the M-6 migration,
  // which will make token_hash the primary lookup key (replacing the plaintext token column).
  // token_hash is currently written by createInvite but not yet used by any query path —
  // this index covers zero queries today but will be needed the moment M-6 is implemented.
  // Do NOT drop this index before M-6 is complete.
  await db.query(`
    CREATE INDEX IF NOT EXISTS aca_supplier_invites_token_hash_idx
      ON aca_supplier_invites(token_hash)
  `);
  // FK index for template_id — countTemplateReferences (template DELETE in-use
  // check) and any future "invites by template" listings scan this instead of
  // the full invites table.
  await db.query(`
    CREATE INDEX IF NOT EXISTS aca_supplier_invites_template_id_idx
      ON aca_supplier_invites(template_id)
      WHERE template_id IS NOT NULL
  `);
}

// L-62: Return the new invite's ID via RETURNING id so callers don't need a separate
// SELECT round-trip. That second lookup could return null in edge cases (replication lag,
// index miss), causing audit events to log inviteId: null and breaking traceability.
// L-94 (option b): token_hash is pre-computed and written here in anticipation of the M-6
// migration, which will convert getInvite/markInviteUsed to look up by token_hash instead
// of the plaintext token column. Until M-6 is implemented, token_hash is written but not
// read by any active query path — do NOT remove it or the L-18 index without first
// completing M-6, or the migration will require re-hashing all existing tokens.
export async function createInvite(
  email: string,
  token: string,
  createdByEmail: string | null = null,
  templateId: number | null = null,
  vendorId: string | null = null
): Promise<number> {
  const db = getPool();
  await ensureInvitesTable();
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const result = await db.query(
    `INSERT INTO aca_supplier_invites (token, token_hash, email, created_by_email, template_id, vendor_id)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [token, tokenHash, email, createdByEmail, templateId, vendorId]
  );
  return result.rows[0].id as number;
}

export interface InviteRecord {
  id: number;
  email: string;
  usedAt: Date | null;
  createdAt: Date;
  createdByEmail: string | null;
  revokedAt: Date | null;
  templateId: number | null;
  vendorId: string | null;
}

export async function getInvite(token: string): Promise<InviteRecord | null> {
  const db = getPool();
  await ensureInvitesTable();
  const result = await db.query(
    `SELECT id, email, used_at, created_at, created_by_email, revoked_at, template_id, vendor_id
       FROM aca_supplier_invites WHERE token = $1`,
    [token]
  );
  if (!result.rows[0]) return null;
  const r = result.rows[0];
  // A revoked invite must be treated as if it does not exist for the supplier-
  // facing flows — the metadata form, the request-link page, etc. all call
  // getInvite() and should bounce the user as cleanly as if the token were
  // never issued. Staff-facing queries use listInvites() instead.
  if (r.revoked_at) return null;
  return {
    id: r.id as number,
    email: r.email as string,
    usedAt: r.used_at as Date | null,
    createdAt: r.created_at as Date,
    createdByEmail: (r.created_by_email as string | null) ?? null,
    revokedAt: r.revoked_at as Date | null,
    templateId: (r.template_id as number | null) ?? null,
    vendorId: (r.vendor_id as string | null) ?? null,
  };
}

// Staff-only — returns every invite irrespective of revocation/use state so the
// dashboard can show the full pipeline (pending, used, revoked).
export interface InviteListItem {
  id: number;
  email: string;
  token: string;
  createdAt: Date;
  usedAt: Date | null;
  revokedAt: Date | null;
  createdByEmail: string | null;
  revokedByEmail: string | null;
  templateId: number | null;
}
export async function listInvites(): Promise<InviteListItem[]> {
  const db = getPool();
  await ensureInvitesTable();
  const result = await db.query(
    `SELECT id, email, token, created_at, used_at, revoked_at,
            created_by_email, revoked_by_email, template_id
       FROM aca_supplier_invites
      ORDER BY created_at DESC
      LIMIT 200`
  );
  return result.rows.map((r) => ({
    id: r.id as number,
    email: r.email as string,
    token: r.token as string,
    createdAt: r.created_at as Date,
    usedAt: r.used_at as Date | null,
    revokedAt: r.revoked_at as Date | null,
    createdByEmail: (r.created_by_email as string | null) ?? null,
    revokedByEmail: (r.revoked_by_email as string | null) ?? null,
    templateId: (r.template_id as number | null) ?? null,
  }));
}

export async function revokeInvite(id: number, revokedByEmail: string): Promise<boolean> {
  const db = getPool();
  await ensureInvitesTable();
  const result = await db.query(
    `UPDATE aca_supplier_invites
       SET revoked_at = NOW(), revoked_by_email = $2
     WHERE id = $1 AND revoked_at IS NULL AND used_at IS NULL`,
    [id, revokedByEmail]
  );
  return (result.rowCount ?? 0) > 0;
}

// Rotates an invite's token in place — used by the supplier-facing
// "request a new link" page after we have verified that the requester's
// email matches the invite. The old token is invalidated by replacement.
export async function rotateInviteToken(
  id: number,
  newToken: string
): Promise<boolean> {
  const db = getPool();
  await ensureInvitesTable();
  const tokenHash = createHash("sha256").update(newToken).digest("hex");
  const result = await db.query(
    `UPDATE aca_supplier_invites
       SET token = $1, token_hash = $2
     WHERE id = $3 AND revoked_at IS NULL AND used_at IS NULL`,
    [newToken, tokenHash, id]
  );
  return (result.rowCount ?? 0) > 0;
}

// Staff- and request-link-flow-only lookup by numeric id. Returns the invite
// regardless of revoked / used state — callers decide what to do with each.
export interface InviteFullRecord {
  id: number;
  email: string;
  createdAt: Date;
  usedAt: Date | null;
  revokedAt: Date | null;
  templateId: number | null;
  vendorId: string | null;
}
export async function getInviteById(id: number): Promise<InviteFullRecord | null> {
  const db = getPool();
  await ensureInvitesTable();
  const result = await db.query(
    `SELECT id, email, created_at, used_at, revoked_at, template_id, vendor_id
       FROM aca_supplier_invites WHERE id = $1`,
    [id]
  );
  if (!result.rows[0]) return null;
  const r = result.rows[0];
  return {
    id: r.id as number,
    email: r.email as string,
    createdAt: r.created_at as Date,
    usedAt: r.used_at as Date | null,
    revokedAt: r.revoked_at as Date | null,
    templateId: (r.template_id as number | null) ?? null,
    vendorId: (r.vendor_id as string | null) ?? null,
  };
}

// Vendor-scoped: open (not used, not revoked) invites for a vendor — the
// "please sign" requests awaiting the logged-in vendor's action. Joined to the
// template name for display. Powers the pending section of /vendor/agreements.
export interface VendorOpenInvite {
  id: number;
  createdAt: Date;
  templateId: number | null;
  templateName: string | null;
}
export async function getOpenInvitesByVendor(vendorId: string): Promise<VendorOpenInvite[]> {
  const db = getPool();
  await ensureInvitesTable();
  const result = await db.query(
    `SELECT i.id, i.created_at, i.template_id, t.name AS template_name
       FROM aca_supplier_invites i
       LEFT JOIN aca_agreement_templates t ON t.id = i.template_id
      WHERE i.vendor_id = $1 AND i.used_at IS NULL AND i.revoked_at IS NULL
      ORDER BY i.created_at DESC`,
    [vendorId]
  );
  return result.rows.map((r) => ({
    id: r.id as number,
    createdAt: r.created_at as Date,
    templateId: (r.template_id as number | null) ?? null,
    templateName: (r.template_name as string | null) ?? null,
  }));
}

// L-64: getInviteIdByTokenHash removed — dead code after L-33 (submit-metadata now uses
// invite.id from getInvite) and L-62 (createInvite returns the row ID via RETURNING id).
// No active callers remain. Confirmed by codebase grep in run 29.

export async function markInviteUsed(token: string): Promise<void> {
  const db = getPool();
  const result = await db.query(
    `UPDATE aca_supplier_invites SET used_at = NOW() WHERE token = $1`,
    [token]
  );
  // L-59: Detect silent no-ops — if 0 rows were updated the invite was not marked used.
  // This can happen if the token was deleted from the DB between getInvite() and this call
  // (extremely unlikely in normal operation but possible via direct DB manipulation).
  // Without this guard the token remains reusable: a subsequent submit-metadata call with
  // the same token would pass the used_at IS NULL check and create a duplicate submission.
  // Throwing here lets the M-15 .catch() log the discrepancy for investigation.
  // Mirrors the rowCount-check pattern established in L-28 (finalizeSignedDocument)
  // and L-58 (storeSigningToken).
  if ((result.rowCount ?? 0) === 0) {
    throw new Error(
      `markInviteUsed: UPDATE matched 0 rows for token (hash prefix: ${token.slice(0, 8)}…) — ` +
      "invite row may have been deleted between getInvite and markInviteUsed"
    );
  }
}

// ── Staff allowlist ──────────────────────────────────────────────────────────
// Replaces the previous "anyone with an @axiomglobal.com email" gate. The
// table holds the explicit set of staff users allowed to access the portal;
// any allowlisted user can add or remove others. Seeded on first run with
// the three founding members (raman.sharma, mohit.arora, jeff.go).

const STAFF_SEED = [
  "shiv.barua@axiomglobal.com",
  "raman.sharma@axiomglobal.com",
  "mohit.arora@axiomglobal.com",
  "priya.arora@axiomglobal.com",
  "jeff.go@axiomglobal.com",
];

// Only these two can remove other members from the allowlist, and neither of
// these two accounts can themselves be removed. Hard-coded by design — this
// is a closed set, not a user-mutable role. Treat as a constitutional invariant.
const STAFF_ADMINS = new Set([
  "shiv.barua@axiomglobal.com",
  "mohit.arora@axiomglobal.com",
  "priya.arora@axiomglobal.com",
]);

export function isStaffAdmin(email: string | null | undefined): boolean {
  return !!email && STAFF_ADMINS.has(email.toLowerCase());
}

export async function ensureStaffAllowlistTable(): Promise<void> {
  const db = getPool();
  await db.query(`
    CREATE TABLE IF NOT EXISTS aca_staff_allowlist (
      id        SERIAL PRIMARY KEY,
      email     TEXT UNIQUE NOT NULL,
      added_by  TEXT,
      added_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS aca_staff_allowlist_email_idx
      ON aca_staff_allowlist(LOWER(email))
  `);
  // Idempotent seed of the three founding members.
  for (const email of STAFF_SEED) {
    await db.query(
      `INSERT INTO aca_staff_allowlist (email, added_by)
       VALUES (LOWER($1), 'system')
       ON CONFLICT (email) DO NOTHING`,
      [email]
    );
  }
}

export async function isStaffAllowlisted(email: string | null | undefined): Promise<boolean> {
  if (!email || typeof email !== "string") return false;
  const db = getPool();
  await ensureStaffAllowlistTable();
  const result = await db.query(
    `SELECT 1 FROM aca_staff_allowlist WHERE LOWER(email) = LOWER($1) LIMIT 1`,
    [email]
  );
  return result.rows.length > 0;
}

export interface StaffMember {
  email: string;
  addedBy: string | null;
  addedAt: Date;
}
export async function listStaffAllowlist(): Promise<StaffMember[]> {
  const db = getPool();
  await ensureStaffAllowlistTable();
  const result = await db.query(
    `SELECT email, added_by, added_at FROM aca_staff_allowlist ORDER BY added_at ASC`
  );
  return result.rows.map((r) => ({
    email: r.email as string,
    addedBy: (r.added_by as string | null) ?? null,
    addedAt: r.added_at as Date,
  }));
}

export async function addStaffMember(email: string, addedBy: string): Promise<void> {
  const db = getPool();
  await ensureStaffAllowlistTable();
  await db.query(
    `INSERT INTO aca_staff_allowlist (email, added_by)
     VALUES (LOWER($1), $2)
     ON CONFLICT (email) DO NOTHING`,
    [email, addedBy]
  );
}

export async function removeStaffMember(email: string): Promise<boolean> {
  const db = getPool();
  await ensureStaffAllowlistTable();
  const result = await db.query(
    `DELETE FROM aca_staff_allowlist WHERE LOWER(email) = LOWER($1)`,
    [email]
  );
  return (result.rowCount ?? 0) > 0;
}

// ── Agreement templates (admin-managed) ──────────────────────────────────────
// Library of supplier-agreement DOCX templates with manually-defined fields.
// NOTE: this table backs the management UI at /agreements/templates only.
// The live invite/submit/sign flow still uses the hard-coded SSA template in
// lib/fillTemplate.ts; wiring uploaded templates into that pipeline is Part B
// of this feature and ships in a separate push.

export type TemplateFieldType =
  | "text"        // single-line free text (default)
  | "textarea"    // multi-line free text
  | "email"       // email address, validated
  | "phone"       // phone/fax, tel input
  | "url"         // web URL, validated
  | "date"        // date picker
  | "number"      // numeric, validated
  | "currency"    // money amount (dollar prefix, 2dp validated)
  | "select"      // operator-defined dropdown options
  | "address"     // composite: street/city/state/zip/country → concatenated into one placeholder
  | "checkbox";   // yes/no; renders in DOCX as ☒ (checked) or ☐ (unchecked)

// Re-exported from lib/templateConstants so server callers can use the
// established import path. Client components should import directly from
// lib/templateConstants to avoid bundling pg.
export { SYSTEM_SIGNATORY_EMAIL_KEY } from "./templateConstants";

export interface TemplateField {
  key: string;            // placeholder name in the DOCX, e.g. "companyName"
  label: string;          // shown on the supplier form
  type: TemplateFieldType;
  required: boolean;
  placeholder?: string;
  helpText?: string;
  options?: string[];     // for type === "select"
  maxLength?: number;
  currencySymbol?: string;       // for currency, default "$"
  addressParts?: ("street" | "street2" | "city" | "state" | "zip" | "country")[]; // for address
}

export interface AgreementTemplate {
  id: number;
  name: string;
  description: string | null;
  docxFilename: string;
  docxByteSize: number;
  fields: TemplateField[];
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  updatedBy: string | null;
}

export async function ensureTemplatesTable(): Promise<void> {
  const db = getPool();
  await db.query(`
    CREATE TABLE IF NOT EXISTS aca_agreement_templates (
      id              SERIAL PRIMARY KEY,
      name            TEXT NOT NULL,
      description     TEXT,
      docx_data       BYTEA NOT NULL,
      docx_filename   TEXT NOT NULL,
      fields          JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_by      TEXT,
      created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by      TEXT,
      updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

export async function listTemplates(): Promise<AgreementTemplate[]> {
  const db = getPool();
  await ensureTemplatesTable();
  // Excludes docx_data on purpose — it's large and not needed for list views.
  const result = await db.query(
    `SELECT id, name, description, docx_filename,
            OCTET_LENGTH(docx_data) AS docx_byte_size,
            fields, created_by, created_at, updated_by, updated_at
       FROM aca_agreement_templates
      ORDER BY updated_at DESC`
  );
  return result.rows.map((r) => ({
    id: r.id as number,
    name: r.name as string,
    description: (r.description as string | null) ?? null,
    docxFilename: r.docx_filename as string,
    docxByteSize: r.docx_byte_size as number,
    fields: (r.fields as TemplateField[]) ?? [],
    createdBy: (r.created_by as string | null) ?? null,
    createdAt: r.created_at as Date,
    updatedBy: (r.updated_by as string | null) ?? null,
    updatedAt: r.updated_at as Date,
  }));
}

export async function getTemplate(id: number): Promise<AgreementTemplate | null> {
  const db = getPool();
  await ensureTemplatesTable();
  const result = await db.query(
    `SELECT id, name, description, docx_filename,
            OCTET_LENGTH(docx_data) AS docx_byte_size,
            fields, created_by, created_at, updated_by, updated_at
       FROM aca_agreement_templates WHERE id = $1`,
    [id]
  );
  if (!result.rows[0]) return null;
  const r = result.rows[0];
  return {
    id: r.id as number,
    name: r.name as string,
    description: (r.description as string | null) ?? null,
    docxFilename: r.docx_filename as string,
    docxByteSize: r.docx_byte_size as number,
    fields: (r.fields as TemplateField[]) ?? [],
    createdBy: (r.created_by as string | null) ?? null,
    createdAt: r.created_at as Date,
    updatedBy: (r.updated_by as string | null) ?? null,
    updatedAt: r.updated_at as Date,
  };
}

export async function getTemplateDocx(
  id: number
): Promise<{ data: Buffer; filename: string } | null> {
  const db = getPool();
  await ensureTemplatesTable();
  const result = await db.query(
    `SELECT docx_data, docx_filename FROM aca_agreement_templates WHERE id = $1`,
    [id]
  );
  if (!result.rows[0]) return null;
  return {
    data: result.rows[0].docx_data as Buffer,
    filename: result.rows[0].docx_filename as string,
  };
}

export async function createTemplate(params: {
  name: string;
  description: string | null;
  docxData: Buffer;
  docxFilename: string;
  fields: TemplateField[];
  createdBy: string;
}): Promise<number> {
  const db = getPool();
  await ensureTemplatesTable();
  const result = await db.query(
    `INSERT INTO aca_agreement_templates
       (name, description, docx_data, docx_filename, fields, created_by, updated_by)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $6)
     RETURNING id`,
    [
      params.name,
      params.description,
      params.docxData,
      params.docxFilename,
      JSON.stringify(params.fields),
      params.createdBy,
    ]
  );
  return result.rows[0].id as number;
}

export type UpdateTemplateResult = "ok" | "not_found" | "conflict";

export async function updateTemplate(
  id: number,
  params: {
    name?: string;
    description?: string | null;
    docxData?: Buffer;
    docxFilename?: string;
    fields?: TemplateField[];
    updatedBy: string;
    // Optimistic-lock token: when provided, the UPDATE only applies if the row's
    // updated_at still matches. A mismatch means another save (or another tab)
    // landed in between, so we report "conflict" instead of silently clobbering.
    expectedUpdatedAt?: Date;
  }
): Promise<UpdateTemplateResult> {
  const db = getPool();
  await ensureTemplatesTable();
  // Dynamic SET — only updates the fields the caller actually passed.
  const sets: string[] = ["updated_by = $2", "updated_at = NOW()"];
  const values: unknown[] = [id, params.updatedBy];
  let n = 3;
  if (params.name !== undefined)        { sets.push(`name = $${n++}`); values.push(params.name); }
  if (params.description !== undefined) { sets.push(`description = $${n++}`); values.push(params.description); }
  if (params.docxData !== undefined)    { sets.push(`docx_data = $${n++}`); values.push(params.docxData); }
  if (params.docxFilename !== undefined){ sets.push(`docx_filename = $${n++}`); values.push(params.docxFilename); }
  if (params.fields !== undefined)      { sets.push(`fields = $${n++}::jsonb`); values.push(JSON.stringify(params.fields)); }

  let where = "WHERE id = $1";
  if (params.expectedUpdatedAt !== undefined) {
    where += ` AND updated_at = $${n++}`;
    values.push(params.expectedUpdatedAt);
  }

  const result = await db.query(
    `UPDATE aca_agreement_templates SET ${sets.join(", ")} ${where}`,
    values
  );
  if ((result.rowCount ?? 0) > 0) return "ok";
  // Zero rows affected: either the id doesn't exist, or (when a lock token was
  // supplied) the row exists but updated_at moved. Distinguish so the caller
  // can return 404 vs 409.
  if (params.expectedUpdatedAt !== undefined) {
    const exists = await db.query(`SELECT 1 FROM aca_agreement_templates WHERE id = $1`, [id]);
    return (exists.rowCount ?? 0) > 0 ? "conflict" : "not_found";
  }
  return "not_found";
}

// Counts active references to a template across invites and submissions. Used
// to block deletion of a template that live records still point at — deleting
// it would orphan those rows and break sign-time rendering + audit trails.
export async function countTemplateReferences(id: number): Promise<number> {
  const db = getPool();
  await ensureTemplatesTable();
  const result = await db.query(
    `SELECT
       (SELECT COUNT(*) FROM aca_supplier_invites     WHERE template_id = $1)
     + (SELECT COUNT(*) FROM aca_supplier_submissions WHERE template_id = $1) AS total`,
    [id]
  );
  return Number(result.rows[0]?.total ?? 0);
}

export async function deleteTemplate(id: number): Promise<boolean> {
  const db = getPool();
  await ensureTemplatesTable();
  const result = await db.query(
    `DELETE FROM aca_agreement_templates WHERE id = $1`,
    [id]
  );
  return (result.rowCount ?? 0) > 0;
}

// ── Amendment requests ────────────────────────────────────────────────────────

// L-134: IMPORTANT — ensureAmendmentRequestsTable() has an implicit dependency on
// ensureTable(): the aca_amendment_requests table declares a FK constraint
// `REFERENCES aca_supplier_submissions(id)`. If this function is ever called before
// ensureTable() has been run (e.g. on a completely fresh DB where aca_supplier_submissions
// does not yet exist), the CREATE TABLE query will fail with
// "ERROR: relation aca_supplier_submissions does not exist".
// Every caller of createAmendmentRequest (or ensureAmendmentRequestsTable directly)
// MUST call ensureTable() first. This will be resolved as part of the M-14 migration-tooling
// remediation, which will move DDL out of hot-path helpers and into a single ordered deploy-time
// migration script — eliminating the ordering dependency entirely.
export async function ensureAmendmentRequestsTable() {
  const db = getPool();
  await db.query(`
    CREATE TABLE IF NOT EXISTS aca_amendment_requests (
      id               SERIAL PRIMARY KEY,
      submission_id    INTEGER NOT NULL REFERENCES aca_supplier_submissions(id),
      signatory_email  TEXT NOT NULL,
      company_name     TEXT NOT NULL,
      ssa_number       TEXT NOT NULL,
      amendment_notes  TEXT NOT NULL,
      created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

export async function createAmendmentRequest(params: {
  submissionId: number;
  signatoryEmail: string;
  companyName: string;
  ssaNumber: string;
  amendmentNotes: string;
}): Promise<number> {
  const db = getPool();
  await ensureAmendmentRequestsTable();
  const result = await db.query(
    `INSERT INTO aca_amendment_requests
       (submission_id, signatory_email, company_name, ssa_number, amendment_notes)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [params.submissionId, params.signatoryEmail, params.companyName, params.ssaNumber, params.amendmentNotes]
  );
  return result.rows[0].id as number;
}

// ── Agreement revisions ──────────────────────────────────────────────────────
// Each staff-uploaded revised DOCX is stored as its own row, indexed by version_number
// (1, 2, 3...) per agreement. The aca_supplier_submissions.amendment_docx column always
// holds the LATEST revision for fast sign-page lookups; this table preserves history
// so the dashboard can show every prior version of the document across amendment cycles.

export async function ensureAgreementRevisionsTable() {
  const db = getPool();
  await db.query(`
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
    )
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS aca_agreement_revisions_agreement_id_idx
      ON aca_agreement_revisions(agreement_id)
  `);
}

export async function insertAgreementRevision(params: {
  agreementId: number;
  docxData: Buffer;
  filename: string;
  uploadedByEmail: string | null;
  amendmentRequestId: number | null;
}): Promise<{ versionNumber: number }> {
  const db = getPool();
  await ensureAgreementRevisionsTable();
  // Atomic insert with version_number = max+1 (or 1 for the first revision).
  // COALESCE handles the case where no prior revisions exist for this agreement.
  const result = await db.query(
    `INSERT INTO aca_agreement_revisions
       (agreement_id, version_number, uploaded_by_email, docx_data, docx_filename, amendment_request_id)
     SELECT $1,
            COALESCE(MAX(version_number), 0) + 1,
            $2, $3, $4, $5
       FROM aca_agreement_revisions WHERE agreement_id = $1
     RETURNING version_number`,
    [params.agreementId, params.uploadedByEmail, params.docxData, params.filename, params.amendmentRequestId]
  );
  return { versionNumber: result.rows[0].version_number as number };
}

export interface AgreementHistoryItem {
  type: "submitted" | "amendment_requested" | "revision_uploaded" | "signed";
  timestamp: string; // ISO
  actorEmail: string | null;
  // For amendment_requested
  amendmentNotes?: string;
  amendmentRequestId?: number;
  // For revision_uploaded
  versionNumber?: number;
  filename?: string;
}

export async function getAgreementHistory(agreementId: number): Promise<AgreementHistoryItem[]> {
  const db = getPool();
  await ensureAmendmentRequestsTable();
  await ensureAgreementRevisionsTable();

  const subRes = await db.query(
    `SELECT submitted_at, signed_at, signatory_email
       FROM aca_supplier_submissions WHERE id = $1`,
    [agreementId]
  );
  const sub = subRes.rows[0];
  if (!sub) return [];

  const amendRes = await db.query(
    `SELECT id, created_at, signatory_email, amendment_notes
       FROM aca_amendment_requests WHERE submission_id = $1
       ORDER BY created_at ASC`,
    [agreementId]
  );

  const revRes = await db.query(
    `SELECT version_number, created_at, uploaded_by_email, docx_filename
       FROM aca_agreement_revisions WHERE agreement_id = $1
       ORDER BY version_number ASC`,
    [agreementId]
  );

  const items: AgreementHistoryItem[] = [];

  items.push({
    type: "submitted",
    timestamp: (sub.submitted_at as Date).toISOString(),
    actorEmail: sub.signatory_email as string,
  });

  for (const a of amendRes.rows) {
    items.push({
      type: "amendment_requested",
      timestamp: (a.created_at as Date).toISOString(),
      actorEmail: a.signatory_email as string,
      amendmentNotes: a.amendment_notes as string,
      amendmentRequestId: a.id as number,
    });
  }

  for (const r of revRes.rows) {
    items.push({
      type: "revision_uploaded",
      timestamp: (r.created_at as Date).toISOString(),
      actorEmail: r.uploaded_by_email as string | null,
      versionNumber: r.version_number as number,
      filename: r.docx_filename as string,
    });
  }

  if (sub.signed_at) {
    items.push({
      type: "signed",
      timestamp: (sub.signed_at as Date).toISOString(),
      actorEmail: sub.signatory_email as string,
    });
  }

  items.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  return items;
}

export async function getAgreementRevision(
  agreementId: number,
  versionNumber: number
): Promise<{ docxData: Buffer; filename: string } | null> {
  const db = getPool();
  const result = await db.query(
    `SELECT docx_data, docx_filename
       FROM aca_agreement_revisions
      WHERE agreement_id = $1 AND version_number = $2`,
    [agreementId, versionNumber]
  );
  if (!result.rows[0]) return null;
  return {
    docxData: result.rows[0].docx_data as Buffer,
    filename: result.rows[0].docx_filename as string,
  };
}

// Flip a submission's status when the supplier requests amendments. Guarded against
// transitioning out of 'completed' so an amendment request submitted after a race
// (e.g. signing token still valid after countersignature) cannot regress an
// already-finalized agreement back to a pre-signed state in the dashboard.
export async function markSubmissionAmendmentRequested(id: number): Promise<void> {
  const db = getPool();
  await db.query(
    `UPDATE aca_supplier_submissions
       SET status = 'amendment_requested'
     WHERE id = $1 AND status <> 'completed'`,
    [id]
  );
}

// ── Audit log ─────────────────────────────────────────────────────────────────

export async function getLastAuditEventHash(agreementId: number): Promise<string | null> {
  const db = getPool();
  const result = await db.query(
    `SELECT event_hash FROM aca_agreement_audit_events
     WHERE agreement_id = $1
     ORDER BY id DESC LIMIT 1`,
    [agreementId]
  );
  return (result.rows[0]?.event_hash as string) ?? null;
}

export async function getLastAuditEventHashByInviteId(inviteId: number): Promise<string | null> {
  const db = getPool();
  const result = await db.query(
    `SELECT event_hash FROM aca_agreement_audit_events
     WHERE invite_id = $1
     ORDER BY id DESC LIMIT 1`,
    [inviteId]
  );
  return (result.rows[0]?.event_hash as string) ?? null;
}

export interface LogAuditEventParams {
  agreementId: number | null;
  inviteId: number | null;
  eventType: AuditEventType;
  actorEmail: string | null;
  actorRole: "supplier" | "axiom" | "system";
  ipAddress: string | null;
  userAgent: string | null;
  eventTimestamp: Date;
  metadata: Record<string, unknown>;
  previousEventHash: string | null;
  eventHash: string;
}

export async function logAuditEvent(params: LogAuditEventParams): Promise<number> {
  const db = getPool();
  // M-20: Always write hash_algorithm_version = 2 for new events. Algorithm v2 uses the
  // recursive deep-sort replacer in computeEventHash that correctly includes all metadata
  // keys. Pre-existing rows retain DEFAULT 1 (old algorithm that silently dropped metadata).
  const result = await db.query(
    `INSERT INTO aca_agreement_audit_events (
       agreement_id, invite_id, event_type, actor_email, actor_role,
       ip_address, user_agent, event_timestamp, event_metadata,
       previous_event_hash, event_hash, hash_algorithm_version
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, 2)
     RETURNING id`,
    [
      params.agreementId,
      params.inviteId,
      params.eventType,
      params.actorEmail,
      params.actorRole,
      params.ipAddress,
      params.userAgent,
      params.eventTimestamp,
      JSON.stringify(params.metadata),
      params.previousEventHash,
      params.eventHash,
    ]
  );
  return result.rows[0].id as number;
}

// ── Finalize signed document ───────────────────────────────────────────────────

export interface FinalizeDocumentParams {
  id: number;
  docxBuffer: Buffer;
  filename: string;
  consentGiven: boolean;
  consentTextExact: string;
  consentedAt: Date;
  signerIp: string;
  signerUserAgent: string;
  // M-11: inviteTokenId removed — it is set correctly at submission time and must not be
  // overwritten here (finalizing with null was silently breaking the invite audit trail).
  signingSessionId: string;
  signedAt: Date;
  documentSha256Hash: string;
  documentByteSize: number;
  // Optional drawn-signature PNG bytes captured by the signing UI. When the signer chose
  // "Type" mode, this is null and the signature line renders the typed name. The image is
  // stored for audit and surfaces in the PDF render that lands with PR #3.
  supplierSignaturePng: Buffer | null;
  signatureMode: "type" | "draw";
}

export async function finalizeSignedDocument(params: FinalizeDocumentParams): Promise<void> {
  const db = getPool();
  // M-11: invite_token_id is intentionally omitted — it was set correctly at submission
  // time and must not be overwritten (previously hardcoded to null, breaking the audit trail).
  const result = await db.query(
    `UPDATE aca_supplier_submissions SET
       status                 = 'completed',
       completed_at           = $1,
       pdf_data               = $2,
       pdf_filename           = $3,
       consent_given          = $4,
       consent_text_exact     = $5,
       consented_at           = $6,
       signer_ip              = $7,
       signer_user_agent      = $8,
       signing_session_id     = $9,
       signed_at              = $10,
       document_sha256_hash   = $11,
       document_byte_size     = $12,
       finalized_at           = $13,
       supplier_signature_png = $14,
       signature_mode         = $15,
       is_finalized           = TRUE
     WHERE id = $16 AND is_finalized = FALSE`,
    [
      params.signedAt,
      params.docxBuffer,
      params.filename,
      params.consentGiven,
      params.consentTextExact,
      params.consentedAt,
      params.signerIp,
      params.signerUserAgent,
      params.signingSessionId,
      params.signedAt,
      params.documentSha256Hash,
      params.documentByteSize,
      params.signedAt,
      params.supplierSignaturePng,
      params.signatureMode,
      params.id,
    ]
  );
  // L-28: Detect silent no-ops — if 0 rows were updated the document was NOT saved.
  // This happens when is_finalized is already TRUE (external modification) or the id
  // is invalid. Throwing here lets the sign route's error handler catch it and prevent
  // a false-success response (email sent, audit logged, but no document stored).
  if ((result.rowCount ?? 0) === 0) {
    throw new Error(
      `finalizeSignedDocument: UPDATE matched 0 rows for id=${params.id} — ` +
      `already finalized or submission not found`
    );
  }
}
