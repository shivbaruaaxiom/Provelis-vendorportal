import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { sendAcaEmail } from "@/lib/aca/email";
import type { SupplierMetadata } from "@/lib/aca/types";
import {
  ensureTable, insertSubmission, nextSsaNumber, markInviteUsed,
  getInvite, getTemplate, logAuditEvent, getLastAuditEventHash,
  storeSigningToken,
} from "@/lib/aca/db";
import { computeEventHash, extractClientIp, type AuditEventPayload } from "@/lib/aca/audit";
// L-127: Use shared HTML encoder — removes the local escHtml() that was a duplicate of
// he() in app/api/sign/[id]/route.ts.  Both functions were identical; centralising in
// lib/htmlEncode prevents the implementations from diverging in future patches.
import { escHtml } from "@/lib/aca/htmlEncode";

export async function POST(req: NextRequest) {
  // L-61: Wrap req.json() so a malformed JSON body returns 400 instead of an unhandled
  // SyntaxError that escapes the inner try/catch (which starts much later) and returns 500.
  let body: SupplierMetadata & {
    inviteToken?: string;
    // Part B: templated submissions carry these instead of the SupplierMetadata
    // shape. Discriminator is templateId being a number.
    templateId?: number;
    metadata?: Record<string, unknown>;
  };
  try {
    body = await req.json() as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  // ── Part B templated branch ────────────────────────────────────────────────
  // When the supplier was sent through a custom template, the form posts
  // { inviteToken, templateId, metadata }. Handle that here and return; the
  // legacy hard-coded-SSA path below is unchanged.
  if (typeof body.templateId === "number" && body.metadata && typeof body.metadata === "object") {
    return handleTemplatedSubmission(req, body);
  }

  const required: (keyof SupplierMetadata)[] = [
    "companyName", "stateOfIncorporation", "fein",
    "dateOfIncorporation", "addressLine1", "city", "addressState", "zip",
    "signatoryName", "signatoryTitle", "signatoryEmail",
  ];
  // L-63: Guard typeof before .trim() — if a client sends a non-string value for any
  // required field (e.g. companyName: 123), body[field]?.trim() throws TypeError because
  // numbers/booleans/objects have no .trim() method. The inner try/catch doesn't cover this
  // validation block, so the unhandled TypeError would return 500 instead of 400.
  for (const field of required) {
    if (typeof body[field] !== "string" || !body[field].trim()) {
      return NextResponse.json({ error: `Missing field: ${field}` }, { status: 400 });
    }
  }

  // L-97: Validate addressLine2 as string type — L-63 covers required fields but optional
  // fields are not in the required-field loop. A non-string value (e.g. addressLine2: 123)
  // bypasses the typeof check and reaches body.addressLine2?.trim() in the insertSubmission
  // arguments. Optional chaining (?.) only short-circuits for null/undefined; for a number
  // it calls (123).trim() which throws TypeError inside the M-21 try block, returning 500
  // instead of 400. An early type guard is consistent with the L-63 pattern for required fields.
  if (body.addressLine2 !== undefined && body.addressLine2 !== null && typeof body.addressLine2 !== "string") {
    return NextResponse.json({ error: "Field must be a string: addressLine2" }, { status: 400 });
  }

  // L-6: Per-field length caps — prevent oversized strings reaching the DB and DOCX template
  // L-17: addressLine2 added — optional field was previously uncapped
  const lengthCaps: Array<[string, string | undefined, number]> = [
    ["companyName", body.companyName, 200],
    ["signatoryName", body.signatoryName, 200],
    ["signatoryTitle", body.signatoryTitle, 100],
    ["signatoryEmail", body.signatoryEmail, 254],
    ["addressLine1", body.addressLine1, 200],
    ["addressLine2", body.addressLine2, 200],
    ["city", body.city, 100],
    ["addressState", body.addressState, 50],
    ["zip", body.zip, 10],
    ["stateOfIncorporation", body.stateOfIncorporation, 100],
    ["dateOfIncorporation", body.dateOfIncorporation, 20],
  ];
  for (const [field, val, max] of lengthCaps) {
    if (val && val.length > max) {
      return NextResponse.json(
        { error: `Field too long: ${field} (max ${max} chars)` },
        { status: 400 }
      );
    }
  }

  // L-6: FEIN format validation — must be ##-#######
  const FEIN_RE = /^\d{2}-\d{7}$/;
  if (!FEIN_RE.test(body.fein.trim())) {
    return NextResponse.json(
      { error: "Invalid FEIN format — expected ##-#######" },
      { status: 400 }
    );
  }

  // L-22: Date-of-incorporation format validation — must be MM/DD/YYYY.
  // The DOCX template replacement and yearOfIncorporation derivation both depend
  // on this format: fillTemplate targets "XX/XX/202" in XML runs, and sign route
  // uses dateOfIncorporation.slice(-4) to extract the year.
  const DATE_RE = /^\d{2}\/\d{2}\/\d{4}$/;
  if (!DATE_RE.test(body.dateOfIncorporation.trim())) {
    return NextResponse.json(
      { error: "Invalid dateOfIncorporation format — expected MM/DD/YYYY" },
      { status: 400 }
    );
  }

  // L-16: Validate signatoryEmail format — prevents a malformed address reaching the DB
  // and causing ESIGN confirmation email delivery to fail silently after signing is complete.
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!EMAIL_RE.test(body.signatoryEmail.trim())) {
    return NextResponse.json(
      { error: "Invalid signatory email address" },
      { status: 400 }
    );
  }

  // H-7 (partial): When an invite token is provided, validate it is genuine, unused,
  // and within the 7-day validity window. This prevents replay of used or expired tokens.
  // Note: submissions with NO token are still accepted (the policy change requiring all
  // submissions to have a valid invite remains an open item in H-7).
  // L-33: Capture invite.id here so we don't need a second getInviteIdByTokenHash
  // lookup later — two DB round-trips for the same record was redundant and the
  // second had a silent .catch(() => null) that could lose the invite association.
  let inviteTokenId: number | null = null;
  // Propagated to the submission so it appears in the vendor's "my agreements".
  let inviteVendorId: string | null = null;
  if (body.inviteToken) {
    // L-47: Reject tokens that are obviously not the 64-hex-char format we issue
    // (randomBytes(32).toString("hex") = exactly 64 chars). An oversized token passed
    // directly to getInvite() would execute a DB query with an arbitrarily long string.
    if (typeof body.inviteToken !== "string" || body.inviteToken.length > 128) {
      return NextResponse.json({ error: "Invalid invite token" }, { status: 403 });
    }
    // L-85: Wrap getInvite in a try/catch — it executes a DB query and can throw on a
    // transient connection error. Previously an unhandled throw here would produce a bare
    // Next.js 500 with no JSON body and no contact guidance. The M-21 try/catch doesn't
    // start until insertSubmission, so these early validation DB calls are unprotected.
    // Returning JSON 500 with guidance lets the supplier know to retry or contact Axiom.
    let invite: Awaited<ReturnType<typeof getInvite>>;
    try {
      invite = await getInvite(body.inviteToken);
    } catch (dbErr) {
      console.error("[submit-metadata] DB error during invite lookup:", dbErr);
      return NextResponse.json(
        { error: "Temporary service error — please try again or contact agreements@axiomglobal.com" },
        { status: 500 }
      );
    }
    if (!invite) {
      return NextResponse.json({ error: "Invalid invite token" }, { status: 403 });
    }
    if (invite.usedAt) {
      return NextResponse.json({ error: "Invite already used" }, { status: 403 });
    }
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    if (invite.createdAt < sevenDaysAgo) {
      return NextResponse.json({ error: "Invite expired" }, { status: 403 });
    }
    inviteTokenId = invite.id;
    inviteVendorId = invite.vendorId;
  }

  // L-85: Wrap ensureTable in a try/catch — same class of defect as above. ensureTable()
  // executes multiple DDL queries and can throw on a transient DB error. Previously a throw
  // here produced a bare Next.js 500 (no JSON, no guidance) because the M-21 try/catch
  // only wraps insertSubmission and later. No record is created at this point so the supplier
  // can safely retry, but they need a proper error response to know that.
  try {
    await ensureTable();
  } catch (dbErr) {
    console.error("[submit-metadata] DB error during ensureTable:", dbErr);
    return NextResponse.json(
      { error: "Temporary service error — please try again or contact agreements@axiomglobal.com" },
      { status: 500 }
    );
  }

  // L-122: `address` variable removed — it was computed here but never used in this route.
  // The combined address string for DOCX template filling is constructed in app/api/sign/[id]/route.ts
  // from the individual fields stored in the DB (addressLine1, addressLine2, city, addressState, zip).
  // Keeping the dead computation here added per-request concatenation overhead, created confusion
  // for future developers, and had a latent inconsistency (city/addressState/zip were not trimmed
  // in the dead variable even though insertSubmission trims them before storage).

  // M-21: Track whether insertSubmission succeeded so the catch block can log the
  // submission ID for manual remediation (signing token re-issue) if a later step fails.
  // L-98: Also track whether nextSsaNumber() succeeded — once the PostgreSQL sequence is
  // incremented (nextval called) the sequence number is permanently consumed even if the
  // subsequent INSERT fails. Without this flag the catch block would log "Error before
  // insertSubmission" which incorrectly implies no sequence number was burned. The gap
  // in the AGT-SSA series (e.g. 0045 → 0047) is permanent; logging it explicitly lets
  // operations understand the gap during audit reconciliation.
  let id: number | null = null;
  let ssaConsumedNumber: string | null = null; // L-98: set after nextSsaNumber() succeeds
  try {

  // L-51: nextSsaNumber() moved inside the try block — previously called before the try,
  // meaning a failed insertSubmission would permanently burn the sequence number while the
  // catch block incorrectly reported "Error before INSERT — no dangling record". Moving
  // it here ensures the sequence is only incremented when we are about to attempt the INSERT.
  const { seqNum, ssaNumber } = await nextSsaNumber();
  // L-98: Record the consumed SSA number so the catch block can log it accurately if
  // insertSubmission subsequently fails. The sequence increment is not reversible.
  ssaConsumedNumber = ssaNumber;

  // L-37: Trim all string fields before storage — validation used .trim() for format checks
  // but stored untrimmed values. A trailing space on dateOfIncorporation causes .slice(-4) to
  // produce a garbled year; a space in fein corrupts the split-run template replacement;
  // a space in signatoryEmail causes the ESIGN confirmation email to bounce silently.
  id = await insertSubmission({
    companyName: body.companyName.trim(),
    stateOfIncorporation: body.stateOfIncorporation.trim(),
    fein: body.fein.trim(),
    dateOfIncorporation: body.dateOfIncorporation.trim(),
    addressLine1: body.addressLine1.trim(),
    addressLine2: body.addressLine2?.trim() ?? "",
    city: body.city.trim(),
    addressState: body.addressState.trim(),
    zip: body.zip.trim(),
    ssaNumber,
    seqNum,
    signatoryName: body.signatoryName.trim(),
    signatoryTitle: body.signatoryTitle.trim(),
    signatoryEmail: body.signatoryEmail.trim(),
    inviteTokenId: inviteTokenId ?? undefined,
    vendorId: inviteVendorId,
  });

  if (body.inviteToken) {
    // M-15: Log failures rather than silently swallowing — a failed mark leaves the token reusable
    // Redact the token in logs — a plaintext 64-char invite token in production logs is a
    // credential leak (an attacker with log access could replay the unused invite). Log the
    // first 8 chars only so ops can still correlate with the DB row via supplier_invites.token_hash
    // / created_at without exposing the secret.
    const tokenPrefix = body.inviteToken.slice(0, 8) + "…";
    await markInviteUsed(body.inviteToken).catch((err: unknown) => {
      console.error("[submit-metadata] Failed to mark invite used — token may be reusable; token prefix:", tokenPrefix, "submission id:", id, err);
    });
  }

  // Generate a one-time signing token — returned to the client so the browser
  // can navigate directly to /sign/[id]?signingToken=... without Clerk magic links.
  const signingToken = randomBytes(32).toString("hex");
  await storeSigningToken(id, signingToken);

  const ip = extractClientIp(req.headers);
  const ua = req.headers.get("user-agent") ?? "unknown";
  const now = new Date();

  // ── Audit events (non-critical — submission is complete even if these fail) ───
  // M-27: These events are non-blocking — storeSigningToken already succeeded so the
  // supplier must receive the signing token regardless of audit write outcomes.
  // L-80: Apply the M-28/L-71/L-56 chain-pointer pattern: each event has its own
  // try/catch so failures are independently logged and the chain pointer only advances
  // when a write is actually persisted. The previous single-try/catch approach logged
  // "Failed to log audit event(s)" even when only document_generated failed (not
  // metadata_submitted), making it impossible to tell from logs which event was missing
  // without querying the DB.
  // L-43: Use trimmed values in audit metadata to match what is stored in the DB (L-37).
  // body.signatoryEmail and body.companyName may have leading/trailing whitespace; the DB
  // stores trimmed versions, so the audit record must match or an auditor sees a discrepancy.
  const trimmedEmail = body.signatoryEmail.trim();
  const trimmedCompany = body.companyName.trim();
  // L-123: Declare once to avoid repeated inline .trim() calls — same maintenance-hazard
  // pattern fixed by L-107 (sign route trimmedTypedName) and L-117 (invites route
  // trimmedSupplierEmail). The non-self-signatory email block uses signatoryName in the
  // HTML greeting; without a local variable a future developer adding another reference
  // could accidentally omit .trim(), silently sending an untrimmed name.
  const trimmedSignatoryName = body.signatoryName.trim();
  const prevHash1 = await getLastAuditEventHash(id).catch(() => null);

  // ── Audit event: metadata_submitted ──────────────────────────────────────────
  const metaPayload: AuditEventPayload = {
    eventType: "metadata_submitted",
    agreementId: id,
    inviteId: inviteTokenId,
    actorEmail: trimmedEmail,
    actorRole: "supplier",
    ipAddress: ip,
    userAgent: ua,
    eventTimestamp: now.toISOString(),
    metadata: { ssaNumber, companyName: trimmedCompany },
  };
  const metaHash = computeEventHash(prevHash1, metaPayload);
  // L-80: Chain pointer — advances only when the event is actually persisted.
  // If metadata_submitted fails, document_generated will chain from prevHash1 instead
  // of metaHash so the stored document_generated event always has a valid predecessor.
  let lastStoredAuditHash: string | null = prevHash1;
  try {
    await logAuditEvent({
      agreementId: id,
      inviteId: inviteTokenId,
      eventType: "metadata_submitted",
      actorEmail: trimmedEmail,
      actorRole: "supplier",
      ipAddress: ip,
      userAgent: ua,
      eventTimestamp: now,
      metadata: { ssaNumber, companyName: trimmedCompany },
      previousEventHash: prevHash1,
      eventHash: metaHash,
    });
    lastStoredAuditHash = metaHash;
  } catch (auditErr) {
    // M-27: Do NOT re-throw — signing token is stored, supplier must receive it.
    // L-80: Log this event specifically so operations can identify exactly which event is missing.
    console.error(
      "[submit-metadata] Failed to log metadata_submitted audit event for submission id=", id,
      "— submission IS valid, signing token IS stored; audit chain gap requires investigation:", auditErr
    );
  }

  // ── Audit event: document_generated ──────────────────────────────────────────
  // L-80: Compute docHash from lastStoredAuditHash (not metaHash directly) so the chain
  // is verifiable even when metadata_submitted failed to persist. Mirrors the M-28
  // pattern used throughout the sign route.
  // L-90: actorEmail: null for automated system events — "system" is not a valid email address
  // and is inconsistent with how other automated events (invite_email_sent, axiom_countersigned)
  // record actorEmail: null. Storing a non-email string in actor_email can confuse verification
  // tooling or reporting queries that treat the column as an email address.
  // L-96: ipAddress: null, userAgent: null — document_generated is an automated system event
  // (signing token generation) and actorRole: "system" designates it as such. The supplier's
  // IP and UA are already captured in the immediately preceding metadata_submitted event
  // (actorRole: "supplier"). Recording the supplier's connection details under a "system" actor
  // is inconsistent with all other system events (invite_email_sent, document_finalized,
  // axiom_countersigned all have null IP/UA) and could mislead an auditor examining the chain
  // about the origin of the "system" action. Same reasoning as L-89 (axiom_countersigned) and
  // L-95 (document_finalized).
  // L-76: Add clarifying note — the event name "document_generated" is misleading because
  // no DOCX bytes exist at this point. The actual document bytes are produced inside the
  // sign route when the supplier visits their signing link (hours or days later). The note
  // clarifies semantics for any auditor examining the stored events. A full rename would
  // require migrating existing event rows and is deferred; the note provides near-term clarity.
  const docPayload: AuditEventPayload = {
    eventType: "document_generated",
    agreementId: id,
    inviteId: inviteTokenId,
    actorEmail: null,
    actorRole: "system",
    ipAddress: null,
    userAgent: null,
    eventTimestamp: now.toISOString(),
    metadata: {
      ssaNumber,
      companyName: trimmedCompany,
      note: "signing token generated; DOCX produced at signing time (not yet)",
    },
  };
  const docHash = computeEventHash(lastStoredAuditHash, docPayload);
  try {
    await logAuditEvent({
      agreementId: id,
      inviteId: inviteTokenId,
      eventType: "document_generated",
      // L-90: actorEmail: null for system events — consistent with invite_email_sent pattern
      // L-96: ipAddress/userAgent: null — automated system event; supplier's IP/UA already
      // captured in metadata_submitted. See docPayload comment above for full reasoning.
      actorEmail: null,
      actorRole: "system",
      ipAddress: null,
      userAgent: null,
      eventTimestamp: now,
      metadata: {
        ssaNumber,
        companyName: trimmedCompany,
        note: "signing token generated; DOCX produced at signing time (not yet)",
      },
      previousEventHash: lastStoredAuditHash,
      eventHash: docHash,
    });
  } catch (auditErr) {
    // M-27: Do NOT re-throw — signing token is stored, supplier must receive it.
    // L-80: Log this event specifically so operations can identify exactly which event is missing.
    console.error(
      "[submit-metadata] Failed to log document_generated audit event for submission id=", id,
      "— submission IS valid, signing token IS stored; audit chain gap requires investigation:", auditErr
    );
  }

  // Send signing link email to the designated signatory. Always runs — the "I am the
  // signatory" shortcut was removed; every submission now emails the signatory and waits
  // for them to follow the link, so the submitter and the signatory are decoupled in the
  // happy path. Non-blocking: a delivery failure does not prevent the submission from
  // succeeding (record and signing token are already stored), and a missing RESEND_API_KEY
  // logs a warning so operators can detect the misconfiguration server-side.
    // Signing-link email — best-effort, via the portal's Microsoft Graph sender.
    // The submission + signing token are already stored, so a delivery failure
    // never fails the request (the in-portal signer also gets the token in the response).
    {
    const baseUrl = process.env.NEXT_PUBLIC_BASE_URL ?? "https://portal.axiomglobal.com";
    const signingLink = `${baseUrl}/sign/${id}?signingToken=${signingToken}`;
    const linkEmail = await sendAcaEmail({
      to: trimmedEmail,
      subject: `Axiom — Please review and sign AGT-SSA-${ssaNumber}`,
      html: `
        <div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:32px 24px">
          <img src="${baseUrl}/axiom-logo.png" alt="Axiom" style="height:36px;margin-bottom:24px" />
          <h2 style="font-size:20px;font-weight:700;color:#111;margin:0 0 12px">Supplier Services Agreement</h2>
          <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 8px">
            Hi ${escHtml(trimmedSignatoryName)},
          </p>
          <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 24px">
            ${escHtml(trimmedCompany)} has submitted company information for a Supplier Services Agreement
            with Axiom Global Technologies. As the designated signatory, please review the agreement and add your signature.
          </p>
          <a href="${signingLink}"
             style="display:inline-block;background:#5C3D99;color:#fff;font-weight:600;font-size:14px;
                    padding:12px 28px;border-radius:8px;text-decoration:none">
            Review &amp; Sign Agreement →
          </a>
          <p style="color:#888;font-size:12px;margin:24px 0 0">
            This signing link is unique to you. You can open it as many times as you need
            to review the agreement; it only becomes invalid once you complete the signature.
          </p>
          <p style="color:#888;font-size:12px;margin:8px 0 0">
            Lost this email?
            <a href="${baseUrl}/request-link?type=sign&amp;id=${id}"
               style="color:#5C3D99;text-decoration:underline">Request a new link</a>.
          </p>
          <p style="color:#aaa;font-size:11px;margin:24px 0 0">
            If you did not expect this email, please contact agreements@axiomglobal.com.
          </p>
        </div>
      `,
    });
    if (!linkEmail.ok) {
      console.error(
        "[submit-metadata] signing link email failed for submission id=", id,
        "to", trimmedEmail, linkEmail.error
      );
    } else {
      // Emit signing_link_sent audit after confirmed delivery (chain-of-custody).
      const linkSentAt = new Date();
      const linkSentPayload: AuditEventPayload = {
        eventType: "signing_link_sent",
        agreementId: id,
        inviteId: inviteTokenId,
        actorEmail: null,
        actorRole: "system",
        ipAddress: null,
        userAgent: null,
        eventTimestamp: linkSentAt.toISOString(),
        metadata: { recipientEmail: trimmedEmail, ssaNumber },
      };
      const linkSentHash = computeEventHash(lastStoredAuditHash, linkSentPayload);
      logAuditEvent({
        agreementId: id,
        inviteId: inviteTokenId,
        eventType: "signing_link_sent",
        actorEmail: null,
        actorRole: "system",
        ipAddress: null,
        userAgent: null,
        eventTimestamp: linkSentAt,
        metadata: { recipientEmail: trimmedEmail, ssaNumber },
        previousEventHash: lastStoredAuditHash,
        eventHash: linkSentHash,
      }).catch((auditErr: unknown) => {
        console.error(
          "[submit-metadata] Failed to log signing_link_sent audit event for submission id=", id,
          "— signing link was delivered; audit chain gap requires investigation:", auditErr
        );
      });
    }
    }

  return NextResponse.json({ ok: true, id, ssaNumber: `AGT-SSA-${ssaNumber}`, signingToken });

  } catch (err) {
    // M-21: Log submission ID (if the INSERT succeeded) so operations can manually issue
    // a new signing token via: UPDATE supplier_submissions SET signing_token = '...' WHERE id = N
    if (id !== null) {
      console.error(
        "[submit-metadata] Fatal error after insertSubmission for id=", id,
        "— submission exists in DB with no signing token, manual remediation required:", err
      );
      return NextResponse.json(
        {
          error:
            "Submission failed due to a server error. Please contact Axiom Global Technologies " +
            "at agreements@axiomglobal.com for assistance.",
        },
        { status: 500 }
      );
    }
    // L-98: Distinguish between "error before nextSsaNumber" (no sequence consumed) and
    // "error during insertSubmission after nextSsaNumber" (sequence permanently consumed).
    // Both return the same 500 to the supplier (they receive a new SSA number on retry),
    // but the log message gives operations the information they need to explain SSA number
    // gaps during audit reconciliation.
    if (ssaConsumedNumber !== null) {
      console.error(
        "[submit-metadata] Error during insertSubmission — SSA sequence number", ssaConsumedNumber,
        "was consumed but no row was created; the gap in the AGT-SSA series is permanent:", err
      );
    } else {
      console.error("[submit-metadata] Error before nextSsaNumber — no sequence number consumed:", err);
    }
    return NextResponse.json({ error: "Submission failed — please try again." }, { status: 500 });
  }
}

// ── Templated submissions (Part B) ──────────────────────────────────────────
// Self-contained handler for custom-template invites. Deliberately separated
// from the legacy SSA path above so changes here can't regress the production
// pipeline. Shares the audit-chain + email-send pattern with the legacy path
// but operates on a flexible metadata payload instead of fixed columns.
async function handleTemplatedSubmission(
  req: NextRequest,
  body: { inviteToken?: string; templateId?: number; metadata?: Record<string, unknown> }
): Promise<NextResponse> {
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL ?? "https://portal.axiomglobal.com";

  if (!body.inviteToken || typeof body.inviteToken !== "string") {
    return NextResponse.json({ error: "Missing inviteToken" }, { status: 400 });
  }
  const templateId = body.templateId;
  if (typeof templateId !== "number" || !Number.isFinite(templateId) || templateId <= 0) {
    return NextResponse.json({ error: "Invalid templateId" }, { status: 400 });
  }

  try {
    await ensureTable();
  } catch (dbErr) {
    console.error("[submit-metadata:templated] DB error in ensureTable:", dbErr);
    return NextResponse.json({ error: "Temporary service error" }, { status: 500 });
  }

  const invite = await getInvite(body.inviteToken).catch(() => null);
  if (!invite) return NextResponse.json({ error: "Invalid invite token" }, { status: 403 });
  if (invite.usedAt) return NextResponse.json({ error: "Invite already used" }, { status: 403 });
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  if (invite.createdAt < sevenDaysAgo) return NextResponse.json({ error: "Invite expired" }, { status: 403 });
  // The invite must be tied to the templateId the form posted. Without this
  // check, anyone with a valid invite token could submit a payload against an
  // arbitrary template, bypassing the admin's intent.
  if (invite.templateId !== templateId) {
    return NextResponse.json({ error: "Template does not match this invite" }, { status: 403 });
  }

  const tpl = await getTemplate(templateId).catch(() => null);
  if (!tpl) return NextResponse.json({ error: "Template not found" }, { status: 404 });

  // Validate the metadata payload against the template's field schema. Coerce
  // every value to a trimmed string for storage — DOCX placeholders accept
  // strings only, and JSONB happily stores strings.
  const incoming = (body.metadata ?? {}) as Record<string, unknown>;
  const cleaned: Record<string, string> = {};
  for (const field of tpl.fields) {
    const raw = incoming[field.key];

    // Checkbox: coerce to a strict "true"/"false" string, then store the
    // tick/empty-box glyph so fillTemplate substitutes it directly. The
    // glyphs (☒ / ☐) render natively in Word without needing the SDT
    // checkbox control, which is what made server-side filling complicated.
    if (field.type === "checkbox") {
      const isTrue =
        raw === true ||
        (typeof raw === "string" && raw.toLowerCase() === "true") ||
        raw === "1" || raw === 1;
      if (field.required && !isTrue) {
        return NextResponse.json({ error: `${field.label} is required` }, { status: 400 });
      }
      cleaned[field.key] = isTrue ? "☒" : "☐"; // ☒ / ☐
      continue;
    }

    const value = raw == null ? "" : String(raw).trim();
    if (field.required && !value) {
      return NextResponse.json({ error: `Missing required field: ${field.label}` }, { status: 400 });
    }
    if (value && field.maxLength != null && value.length > field.maxLength) {
      return NextResponse.json({ error: `${field.label} exceeds ${field.maxLength} characters` }, { status: 400 });
    }
    if (value && field.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      return NextResponse.json({ error: `${field.label} must be a valid email` }, { status: 400 });
    }
    if (value && field.type === "select" && field.options && !field.options.includes(value)) {
      return NextResponse.json({ error: `${field.label} must be one of the listed options` }, { status: 400 });
    }
    if (value) cleaned[field.key] = value;
  }

  // Promote "well-known" keys (companyName, signatoryName, signatoryTitle,
  // signatoryEmail) from the metadata into their dedicated columns so the
  // existing dashboard table + signing flow continue to work without reading
  // JSONB. Missing keys default to empty string — the dashboard renders "—".
  const wellKnown = (k: string) => cleaned[k] ?? "";
  const signatoryEmail = wellKnown("signatoryEmail") || invite.email;

  let id: number | null = null;
  let ssaConsumedNumber: string | null = null;
  try {
    const { seqNum, ssaNumber } = await nextSsaNumber();
    ssaConsumedNumber = ssaNumber;

    id = await insertSubmission({
      companyName:           wellKnown("companyName"),
      stateOfIncorporation:  wellKnown("stateOfIncorporation"),
      fein:                  wellKnown("fein"),
      dateOfIncorporation:   wellKnown("dateOfIncorporation"),
      addressLine1:          wellKnown("addressLine1") || wellKnown("address") || "",
      addressLine2:          wellKnown("addressLine2"),
      city:                  wellKnown("city"),
      addressState:          wellKnown("addressState"),
      zip:                   wellKnown("zip"),
      ssaNumber,
      seqNum,
      signatoryName:         wellKnown("signatoryName"),
      signatoryTitle:        wellKnown("signatoryTitle"),
      signatoryEmail,
      inviteTokenId:         invite.id,
      templateId,
      metadata:              cleaned,
      vendorId:              invite.vendorId,
    });

    await markInviteUsed(body.inviteToken).catch((err: unknown) => {
      console.error("[submit-metadata:templated] markInviteUsed failed for id=", id, err);
    });

    // ── Audit chain: supplier_metadata_submitted ──────────────────────────
    const reqHeaders = req.headers;
    const ip = extractClientIp(reqHeaders);
    const ua = reqHeaders.get("user-agent") ?? "unknown";
    const prevHash = await getLastAuditEventHash(id).catch(() => null);
    const now = new Date();
    const submittedPayload: AuditEventPayload = {
      eventType: "metadata_submitted",
      agreementId: id,
      inviteId: invite.id,
      actorEmail: signatoryEmail || null,
      actorRole: "supplier",
      ipAddress: ip,
      userAgent: ua,
      eventTimestamp: now.toISOString(),
      metadata: { ssaNumber, templateId, templateName: tpl.name, fieldKeys: tpl.fields.map((f) => f.key) },
    };
    const submittedHash = computeEventHash(prevHash, submittedPayload);
    let lastStoredHash = prevHash;
    try {
      await logAuditEvent({
        agreementId: id,
        inviteId: invite.id,
        eventType: "metadata_submitted",
        actorEmail: signatoryEmail || null,
        actorRole: "supplier",
        ipAddress: ip,
        userAgent: ua,
        eventTimestamp: now,
        metadata: { ssaNumber, templateId, templateName: tpl.name, fieldKeys: tpl.fields.map((f) => f.key) },
        previousEventHash: prevHash,
        eventHash: submittedHash,
      });
      lastStoredHash = submittedHash;
    } catch (auditErr) {
      console.error("[submit-metadata:templated] Audit chain failed for id=", id, auditErr);
    }

    // ── Issue + store signing token ────────────────────────────────────────
    const signingToken = randomBytes(32).toString("hex");
    await storeSigningToken(id, signingToken);

    // ── Send signing-link email ────────────────────────────────────────────
    if (signatoryEmail) {
      const signingLink = `${baseUrl}/sign/${id}?signingToken=${signingToken}`;
      const linkEmail = await sendAcaEmail({
        to: signatoryEmail,
        subject: `Action required — sign ${escHtml(tpl.name)} (AGT-SSA-${ssaNumber})`,
        html: `
          <div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:32px 24px">
            <img src="${baseUrl}/axiom-logo.png" alt="Axiom" style="height:36px;margin-bottom:24px" />
            <h2 style="font-size:20px;font-weight:700;color:#111;margin:0 0 12px">Action required: review and sign</h2>
            <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 24px">
              ${escHtml(wellKnown("companyName") || invite.email)} has submitted information for
              <strong>${escHtml(tpl.name)}</strong> with Axiom Global Technologies.
              As the designated signatory, please review and sign.
            </p>
            <a href="${signingLink}"
               style="display:inline-block;background:#5C3D99;color:#fff;font-weight:600;font-size:14px;
                      padding:12px 28px;border-radius:8px;text-decoration:none">
              Review &amp; Sign Agreement →
            </a>
            <p style="color:#888;font-size:12px;margin:24px 0 0">
              This signing link is unique to you. You can open it as many times as you need
              to review the agreement; it only becomes invalid once you complete the signature.
            </p>
            <p style="color:#888;font-size:12px;margin:8px 0 0">
              Lost this email?
              <a href="${baseUrl}/request-link?type=sign&amp;id=${id}"
                 style="color:#5C3D99;text-decoration:underline">Request a new link</a>.
            </p>
            <p style="color:#aaa;font-size:11px;margin:24px 0 0">
              If you did not expect this email, please contact agreements@axiomglobal.com.
            </p>
          </div>
        `,
      });
      if (!linkEmail.ok) {
        console.error("[submit-metadata:templated] email send failed for id=", id, linkEmail.error);
      } else {
        // signing_link_sent audit event after confirmed delivery
        logAuditEvent({
          agreementId: id!,
          inviteId: invite.id,
          eventType: "signing_link_sent",
          actorEmail: null,
          actorRole: "system",
          ipAddress: null,
          userAgent: null,
          eventTimestamp: new Date(),
          metadata: { recipientEmail: signatoryEmail, ssaNumber },
          previousEventHash: lastStoredHash,
          eventHash: computeEventHash(lastStoredHash, {
            eventType: "signing_link_sent",
            agreementId: id!,
            inviteId: invite.id,
            actorEmail: null,
            actorRole: "system",
            ipAddress: null,
            userAgent: null,
            eventTimestamp: new Date().toISOString(),
            metadata: { recipientEmail: signatoryEmail, ssaNumber },
          }),
        }).catch((auditErr) => {
          console.error("[submit-metadata:templated] signing_link_sent audit write failed for id=", id, auditErr);
        });
      }
    } else {
      console.warn("[submit-metadata:templated] No signatoryEmail resolved for id=", id, "— supplier will need a request-link resend");
    }

    return NextResponse.json({
      ok: true,
      id,
      ssaNumber: `AGT-SSA-${ssaNumber}`,
      signingToken,
    });
  } catch (err) {
    if (id != null) {
      console.error(
        "[submit-metadata:templated] Fatal error after insertSubmission for id=", id,
        "SSA=", ssaConsumedNumber, err
      );
    } else if (ssaConsumedNumber != null) {
      console.error(
        "[submit-metadata:templated] SSA sequence number", ssaConsumedNumber,
        "was consumed but no row was created:", err
      );
    } else {
      console.error("[submit-metadata:templated] Error before nextSsaNumber:", err);
    }
    return NextResponse.json({ error: "Submission failed — please try again." }, { status: 500 });
  }
}
