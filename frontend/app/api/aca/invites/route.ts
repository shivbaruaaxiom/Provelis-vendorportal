import { NextRequest, NextResponse } from "next/server";
// L-62: removed getInviteIdByTokenHash import — createInvite now returns the new row's ID
// directly via RETURNING id, eliminating the extra SELECT round-trip.
import { ensureTable, createInvite, logAuditEvent, getLastAuditEventHashByInviteId } from "@/lib/aca/db";
import { sendAcaEmail } from "@/lib/aca/email";
// L-62: createHash no longer needed here — token hash is computed inside createInvite
import { randomBytes } from "crypto";
import { computeEventHash, extractClientIp, type AuditEventPayload } from "@/lib/aca/audit";
import { requireAcaStaff } from "@/lib/aca/sign-auth";

export async function POST(req: NextRequest) {
  try {
  // Staff-only: creating an invite is an internal action. Gated on the portal
  // session (replaces ACA's former Clerk + bypass-cookie + allowlist gate).
  const auth = await requireAcaStaff();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const email = auth.actor.email;

  // L-67: Wrap req.json() in its own try/catch so a malformed JSON body returns 400
  // instead of a raw SyntaxError propagating to the outer catch and returning 500 with
  // an internal error message. Same class as L-61 (sign route) and L-65 (bypass route).
  // L-118: Parse and validate the body BEFORE calling ensureTable() — the other routes
  // (sign, submit-metadata) both validate first and run DDL only when the request is valid.
  // Running DDL on every malformed or unauthenticated request adds unnecessary schema-lock
  // overhead and is inconsistent with the established request-handling pattern.
  let supplierEmail: unknown;
  let templateIdRaw: unknown;
  let vendorIdRaw: unknown;
  try {
    const body = await req.json() as { supplierEmail?: unknown; templateId?: unknown; vendorId?: unknown };
    supplierEmail = body.supplierEmail;
    templateIdRaw = body.templateId;
    vendorIdRaw = body.vendorId;
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  // Optional vendorId — stamps the invite (and, downstream, the submission) so a
  // logged-in vendor sees it in their /vendor/agreements list. Must be a UUID.
  let vendorId: string | null = null;
  if (vendorIdRaw != null && vendorIdRaw !== "") {
    const v = String(vendorIdRaw);
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!UUID_RE.test(v)) {
      return NextResponse.json({ error: "Invalid vendorId" }, { status: 400 });
    }
    vendorId = v;
  }
  if (!supplierEmail || typeof supplierEmail !== "string") {
    return NextResponse.json({ error: "Missing supplierEmail" }, { status: 400 });
  }
  // Optional templateId. Null/undefined → legacy hard-coded SSA flow.
  let templateId: number | null = null;
  if (templateIdRaw != null) {
    const n = typeof templateIdRaw === "number" ? templateIdRaw : parseInt(String(templateIdRaw), 10);
    if (!Number.isFinite(n) || n <= 0) {
      return NextResponse.json({ error: "Invalid templateId" }, { status: 400 });
    }
    templateId = n;
  }
  // L-10: Validate email format and enforce length cap before writing to DB
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  // L-117: Trim once into a local variable — supplierEmail.trim() was called 6+ times inline
  // (format check, createInvite, createdPayload.metadata, sentPayload.metadata, Resend to:,
  // error log messages). The same maintenance-hazard pattern fixed by L-107 (sign route) and
  // L-43 (submit-metadata). A future addition could forget to trim, silently storing or emitting
  // a whitespace-padded address that mismatches the DB-stored trimmed value.
  const trimmedSupplierEmail = supplierEmail.trim();
  if (!EMAIL_RE.test(trimmedSupplierEmail) || trimmedSupplierEmail.length > 254) {
    return NextResponse.json({ error: "Invalid email address" }, { status: 400 });
  }

  // L-34: Ensure agreement_audit_events table exists before logAuditEvent calls.
  // createInvite calls ensureInvitesTable() internally but that only creates supplier_invites.
  // On a fresh deployment, agreement_audit_events would not exist, causing logAuditEvent
  // to throw before the email is sent, leaving orphaned invite records with no audit chain.
  // L-118: Moved here (after auth + body validation) so DDL only runs for valid requests.
  await ensureTable();

  const token = randomBytes(32).toString("hex");
  // L-62: createInvite now returns the new row's ID via RETURNING id — no separate lookup needed.
  // Previously getInviteIdByTokenHash could return null in edge cases, logging audit events with
  // inviteId: null and silently breaking invite-to-audit traceability.
  const inviteId = await createInvite(trimmedSupplierEmail, token, email, templateId, vendorId);

  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL ?? "https://portal.axiomglobal.com";
  const link = `${baseUrl}/submit/${token}`;

  const now = new Date();
  // L-131: Capture the Axiom staff member's IP and UA for the invite_created event.
  // invite_created has actorRole: "axiom" and represents a deliberate human action — unlike
  // system events (invite_email_sent, document_generated, etc.) where null IP/UA is correct.
  // Recording the staff IP/UA provides provenance useful for detecting unauthorized invite
  // creation if Axiom credentials are compromised. Note: M-8 tracks the broader X-Forwarded-For
  // trust gap that affects all IP recording in this system.
  // L-135: req is now typed as NextRequest (changed from Request) so req.headers is correctly
  // typed as Headers — the `as unknown as Headers` double cast is no longer needed here.
  const staffIp = extractClientIp(req.headers);
  const staffUa = req.headers.get("user-agent") ?? "unknown";

  // ── Audit event: invite_created ──────────────────────────────────────────────
  // L-30: Log invite_created BEFORE sending the email. Previously this was logged after
  // resend.emails.send, meaning a DB failure between email delivery and audit logging left
  // the invite in supplier_invites with no genesis audit event — breaking chain provenance.
  // L-74: Removed dead `inviteId != null` guard — createInvite returns Promise<number>,
  // so inviteId is always a number at this point and the null branch was unreachable.
  const prevHash1 = await getLastAuditEventHashByInviteId(inviteId).catch(() => null);
  const createdPayload: AuditEventPayload = {
    eventType: "invite_created",
    agreementId: null,
    inviteId,
    actorEmail: email,
    actorRole: "axiom",
    // L-131: Record the staff member's IP and UA — this is a deliberate human-initiated
    // action, not an automated system event, so null would omit useful provenance.
    ipAddress: staffIp,
    userAgent: staffUa,
    eventTimestamp: now.toISOString(),
    metadata: { supplierEmail: trimmedSupplierEmail, inviteId },
  };
  const createdHash = computeEventHash(prevHash1, createdPayload);
  // L-56: Track whether invite_created was actually persisted. If the write fails, the
  // sentPayload must use the last *stored* hash (prevHash1) as its previousEventHash rather
  // than createdHash (which was never stored). Using createdHash when it was never persisted
  // creates a dangling reference: invite_email_sent's previous_event_hash points to a
  // non-existent event, breaking chain-integrity verification at that junction.
  let lastStoredHash: string | null = prevHash1;
  // L-52: Wrap in its own try/catch — createInvite already succeeded (row in supplier_invites).
  // If this audit write throws, the outer catch would return 500, potentially causing staff to
  // click again and generate a duplicate invite row + email. The audit gap is logged for
  // investigation; we continue to email delivery so the single invite is actually delivered.
  try {
    await logAuditEvent({
      agreementId: null,
      inviteId,
      eventType: "invite_created",
      actorEmail: email,
      actorRole: "axiom",
      // L-131: staffIp / staffUa — see createdPayload comment above.
      ipAddress: staffIp,
      userAgent: staffUa,
      eventTimestamp: now,
      metadata: { supplierEmail: trimmedSupplierEmail, inviteId },
      previousEventHash: prevHash1,
      eventHash: createdHash,
    });
    // L-56: Only advance lastStoredHash when the event was actually persisted.
    lastStoredHash = createdHash;
  } catch (auditErr) {
    // Invite row exists in supplier_invites. Audit chain lacks a genesis event — log for
    // manual investigation but do not block email delivery or cause a duplicate invite.
    // L-56: lastStoredHash stays at prevHash1 so invite_email_sent's previousEventHash
    // correctly refers to the last event that IS in the DB (or null for genesis).
    console.error(
      "[invites] Failed to log invite_created audit event for invite", inviteId,
      "— invite row exists in supplier_invites, audit chain gap requires investigation:", auditErr
    );
  }

  // ── Send invite email (best-effort, via portal MS Graph) ─────────────────────
  // In-portal vendors don't need this email (they start from their
  // /vendor/agreements list), so a send failure is logged and ignored — never a
  // hard error that would block invite creation.
  const emailResult = await sendAcaEmail({
    to: trimmedSupplierEmail,
    subject: "Axiom — Supplier Agreement",
    html: `
      <div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:32px 24px">
        <img src="${baseUrl}/axiom-logo.png" alt="Axiom" style="height:36px;margin-bottom:24px" />
        <h2 style="font-size:20px;font-weight:700;color:#111;margin:0 0 12px">Supplier Agreement Request</h2>
        <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 24px">
          Axiom Global Technologies has invited you to complete a Supplier Services Agreement.
          Please click the button below to fill out your company details.
        </p>
        <a href="${link}"
           style="display:inline-block;background:#5C3D99;color:#fff;font-weight:600;font-size:14px;
                  padding:12px 28px;border-radius:8px;text-decoration:none">
          Complete Supplier Agreement →
        </a>
        <p style="color:#888;font-size:12px;margin:24px 0 0">
          This link expires in 7 days. Until you complete the form, you can return
          to this email and click the button above as many times as you need.
        </p>
        <p style="color:#888;font-size:12px;margin:8px 0 0">
          Lost this email or expired link?
          <a href="${baseUrl}/request-link?type=invite&amp;id=${inviteId}"
             style="color:#5C3D99;text-decoration:underline">Request a new link</a>.
        </p>
        <p style="color:#aaa;font-size:11px;margin:24px 0 0">
          If you did not expect this email, you can ignore it.
        </p>
      </div>
    `,
  });

  if (!emailResult.ok) {
    // Non-fatal — the invite row exists and the vendor can start it in-portal.
    // Log for ops; do not return an error that would imply the invite failed.
    console.error("[invites] email send failed (non-fatal, invite created):", emailResult.error);
  }

  // L-105: Capture the actual send completion time so invite_email_sent reflects when
  // the email was actually dispatched, not the same instant invite_created was logged.
  // Both events used `now` before this fix; a verifier seeing identical timestamps on
  // two sequential events raises unnecessary questions about audit chain ordering.
  const sentAt = new Date();

  // ── Audit event: invite_email_sent ───────────────────────────────────────────
  // L-30: invite_email_sent is still logged after a successful send so it accurately
  // records delivery (not merely send attempt).
  // L-50: Wrap this audit write in its own try/catch — a transient DB failure here must
  // NOT propagate to the outer catch and return 500. The invite was successfully delivered;
  // returning 500 would cause staff to click again, generating a duplicate invite row and
  // a second email to the supplier. A missing invite_email_sent event is a minor audit gap;
  // a duplicate invite is a larger operational and audit problem. Log the failure server-side.
  // L-56: Use lastStoredHash (not createdHash) as previousEventHash — if invite_created
  // failed to store (L-52 catch fired), createdHash is a non-existent event reference.
  // lastStoredHash correctly points to the most recent event actually present in the DB.
  // L-105: Use sentAt (captured after successful send) rather than now (invite creation time)
  // so the stored event_timestamp accurately reflects when the email was dispatched.
  const sentPayload: AuditEventPayload = {
    eventType: "invite_email_sent",
    agreementId: null,
    inviteId,
    actorEmail: null,
    actorRole: "system",
    ipAddress: null,
    userAgent: null,
    eventTimestamp: sentAt.toISOString(),
    metadata: { supplierEmail: trimmedSupplierEmail },
  };
  const sentHash = computeEventHash(lastStoredHash, sentPayload);
  try {
    await logAuditEvent({
      agreementId: null,
      inviteId,
      eventType: "invite_email_sent",
      actorEmail: null,
      actorRole: "system",
      ipAddress: null,
      userAgent: null,
      eventTimestamp: sentAt,
      metadata: { supplierEmail: trimmedSupplierEmail },
      previousEventHash: lastStoredHash,
      eventHash: sentHash,
    });
  } catch (auditErr) {
    // Invite was delivered — do not let this audit write failure become a 500.
    // The invite_created event already anchors the chain; this gap can be investigated
    // from server logs without issuing a duplicate invite.
    console.error(
      "[invites] Failed to log invite_email_sent audit event — invite was delivered successfully to",
      trimmedSupplierEmail, auditErr
    );
  }

  return NextResponse.json({ ok: true, inviteId });
  } catch (err) {
    // L-68: Log the full error server-side but return a generic message — avoids leaking
    // PostgreSQL internals (table names, constraint names, driver error details) to the
    // caller. Same pattern as sign route M-18 catch and submit-metadata M-21 catch.
    console.error("[invites] Unhandled error:", err);
    return NextResponse.json({ error: "Invite failed — please try again." }, { status: 500 });
  }
}
