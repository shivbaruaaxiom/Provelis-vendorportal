import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import {
  getSubmissionForSigning, ensureTable,
  finalizeSignedDocument, logAuditEvent, getLastAuditEventHash,
  atomicConsumeSigningToken, setComplianceDocumentId,
} from "@/lib/aca/db";
import { fillTemplate } from "@/lib/aca/fillTemplate";
import { appendAuditCertificate } from "@/lib/aca/auditCertificate";
import { convertDocxToPdf } from "@/lib/aca/convertDocxToPdf";
import { handoffSignedAgreement } from "@/lib/aca/compliance-handoff";
import { sendAcaEmail } from "@/lib/aca/email";
import {
  computeEventHash, extractClientIp, sha256Hex, buildConsentText,
  type AuditEventPayload,
} from "@/lib/aca/audit";
// L-127: Use shared HTML encoder — replaces the local `he()` that was a duplicate
// of `escHtml()` in app/api/submit-metadata/route.ts.  Both were identical; having
// two copies created a divergence risk for any future encoding extensions.
import { escHtml as he } from "@/lib/aca/htmlEncode";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const numId = parseInt(id, 10);
  if (isNaN(numId)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  // ESIGN copy email is best-effort (see delivery block below): in-portal signers
  // can download their executed copy from their Agreements list, so a missing
  // Resend key must NOT block signing. The email is simply skipped when absent.

  // L-24: signerEmail removed from body type — it was declared but never validated or
  // used. The authoritative signatory email always comes from the DB (sub.signatoryEmail).
  // L-61: Wrap req.json() so a malformed JSON body returns 400 instead of an unhandled
  // SyntaxError that bypasses all validation (which is outside the M-18 try/catch) and
  // returns 500.
  // L-93: Removed consentedAt from body type — field was dead code after M-10 discarded
  // the client-supplied timestamp in favour of server now. Leaving it in the type was a
  // maintenance hazard: a future developer might assume it is consumed and reintroduce
  // reliance on the client-controlled value, bypassing the M-10 fix.
  let body: {
    typedName?: string;
    consentText?: string;
    signingToken?: string;
    signatureMode?: string;
    drawnSignaturePng?: string;
  };
  try {
    body = await req.json() as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  // L-110: Guard typeof before .trim() — if a client sends typedName: 123 (a number),
  // body.typedName?.trim() throws TypeError because numbers have no .trim() method.
  // Optional chaining (?.) only short-circuits for null/undefined, not for wrong-type
  // truthy values. A TypeError here is outside the M-18 try/catch (which starts much
  // later) so it propagates as an unhandled 500 instead of a clean 400. Same class of
  // defect as L-63 (submit-metadata required-field loop) and L-97 (addressLine2).
  if (typeof body.typedName !== 'string' || !body.typedName.trim())
    return NextResponse.json({ error: "typedName is required" }, { status: 400 });
  // L-107: Compute trimmedTypedName once and reuse — body.typedName.trim() was called 6+
  // times inline, creating a maintenance risk where a future reference could accidentally
  // omit .trim(). The pattern follows trimmedEmail/trimmedCompany in submit-metadata.
  const trimmedTypedName = body.typedName.trim();
  // L-46: Cap typedName length — it is embedded into the DOCX template as the supplier
  // signature via fillTemplate and also used in the ESIGN confirmation email. An unbounded
  // string could produce an oversized DOCX or abnormal email rendering.
  if (trimmedTypedName.length > 200)
    return NextResponse.json({ error: "typedName too long (max 200 chars)" }, { status: 400 });
  // L-110: Same typeof guard for consentText — a non-string value (e.g. consentText: true)
  // would cause body.consentText?.trim() to throw TypeError for the same reason as typedName.
  // consentText appears in multiple subsequent calls (.normalize, .trim, .length) so a type
  // guard here prevents all of them from needing individual protections.
  if (typeof body.consentText !== 'string' || !body.consentText.trim())
    return NextResponse.json({ error: "consent is required" }, { status: 400 });
  // L-70: Cap consentText length — H-9 rejects non-matching text but the trim+comparison
  // still materialises the full string first. A generous cap (2000 chars) blocks oversized
  // memory allocation before the comparison without affecting any valid consent submission
  // (buildConsentText produces ~400 chars).
  if (body.consentText.trim().length > 2000)
    return NextResponse.json({ error: "consentText too long (max 2000 chars)" }, { status: 400 });
  // L-60: Validate signingToken type and length — mirrors the L-47 guard on inviteToken
  // in submit-metadata. Tokens are always 64-char hex strings; an oversized string passed
  // to atomicConsumeSigningToken executes a DB query with an abnormally large parameter.
  // 128-char cap is double the expected length, providing headroom for future format changes
  // while rejecting clearly-invalid inputs before they reach the database.
  if (!body.signingToken || typeof body.signingToken !== "string" || body.signingToken.length > 128)
    return NextResponse.json({ error: "signingToken is required" }, { status: 400 });

  // Signature mode: "type" keeps the existing Brush-Script typed-name signature; "draw"
  // additionally carries a PNG of the supplier's drawn signature, stored for audit and
  // for the PDF render that lands in PR #3. Typed name remains required in both modes —
  // it is the canonical legal-record identity used by the audit chain and DOCX template.
  const signatureMode: "type" | "draw" =
    body.signatureMode === "draw" ? "draw" :
    body.signatureMode === "type" ? "type" :
    "type"; // back-compat: clients that pre-date this field default to "type"
  let supplierSignaturePng: Buffer | null = null;
  if (signatureMode === "draw") {
    if (typeof body.drawnSignaturePng !== "string" || !body.drawnSignaturePng.startsWith("data:image/png;base64,")) {
      return NextResponse.json({ error: "drawnSignaturePng must be a PNG data URL when signatureMode is 'draw'" }, { status: 400 });
    }
    // 1 MB cap on the base64 payload (~750 KB decoded). Typical drawn signatures are <50 KB;
    // a 1 MB cap allows generous high-DPI / wide-canvas captures while rejecting obvious abuse
    // (large images uploaded as signatures) before they hit DB storage.
    const base64 = body.drawnSignaturePng.slice("data:image/png;base64,".length);
    if (base64.length > 1_000_000) {
      return NextResponse.json({ error: "drawnSignaturePng too large (max ~750 KB decoded)" }, { status: 400 });
    }
    try {
      supplierSignaturePng = Buffer.from(base64, "base64");
    } catch {
      return NextResponse.json({ error: "drawnSignaturePng is not valid base64" }, { status: 400 });
    }
    // PNG magic-byte check — refuses base64 that decodes to anything else (JPEG, SVG, junk).
    // PNG starts with: 89 50 4E 47 0D 0A 1A 0A
    const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
    if (supplierSignaturePng.length < 8 || !supplierSignaturePng.subarray(0, 8).equals(PNG_MAGIC)) {
      return NextResponse.json({ error: "drawnSignaturePng decoded bytes are not a valid PNG" }, { status: 400 });
    }
  }

  // L-84: Wrap pre-M-18 DB calls in a try/catch. ensureTable and getSubmissionForSigning are
  // called before atomicConsumeSigningToken, so no token has been consumed yet if they throw.
  // A bare unhandled exception here returns a generic Next.js 500 with no JSON body and no
  // contact guidance. A proper try/catch returns a JSON 500 with guidance so the supplier knows
  // to retry or contact Axiom. This is the API-route equivalent of L-82 (sign page DB calls).
  let sub: Awaited<ReturnType<typeof getSubmissionForSigning>> | null = null;
  try {
    await ensureTable();
    sub = await getSubmissionForSigning(numId);
  } catch (dbErr) {
    console.error("[sign] DB error during pre-validation for agreement", numId, dbErr);
    return NextResponse.json(
      { error: "Temporary service error — please try again or contact agreements@axiomglobal.com" },
      { status: 500 }
    );
  }
  if (!sub) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (sub.status === "completed")
    return NextResponse.json({ error: "Already signed" }, { status: 409 });

  // H-9: Verify the submitted consentText matches the canonical server-side form.
  // Prevents a client from substituting an arbitrary string as the official consent record.
  const expectedConsent = buildConsentText({
    signerName: trimmedTypedName,
    companyName: sub.companyName,
    ssaNumber: sub.ssaNumber,
  });
  // L-102: Apply Unicode NFC normalization before comparing — on some platforms (macOS/iOS)
  // the browser may submit characters in NFD form while buildConsentText produces NFC.
  // A supplier whose name contains accented characters (é, ñ, ü, etc.) could receive a
  // spurious 400 rejection even though the content is semantically identical. NFC is the
  // W3C Character Model standard for web text; applying it to both sides eliminates
  // normalization-form mismatches without changing the semantic meaning of the comparison.
  if (body.consentText.normalize("NFC").trim() !== expectedConsent.normalize("NFC").trim()) {
    return NextResponse.json(
      { error: "consent text does not match required form" },
      { status: 400 }
    );
  }

  // M-7: Atomically consume the signing token — eliminates TOCTOU race between
  // validation and consumption that could allow duplicate finalizations.
  // L-99: Wrap in try/catch — atomicConsumeSigningToken runs a SELECT pre-check then
  // an atomic UPDATE. A transient DB error at either point would previously escape all
  // error handling and return a bare Next.js 500 with no JSON body and no contact guidance.
  // Token state after a throw on the UPDATE is ambiguous (the UPDATE may have committed
  // before the connection dropped). On a supplier retry, the L-87/M-30 path in
  // atomicConsumeSigningToken will correctly diagnose the state (consumed-but-unfinished
  // vs genuinely invalid). Log with numId so operations can investigate if needed.
  let tokenCheck: Awaited<ReturnType<typeof atomicConsumeSigningToken>>;
  try {
    tokenCheck = await atomicConsumeSigningToken(numId, body.signingToken);
  } catch (tokenErr) {
    console.error(
      "[sign] DB error during token consumption for agreement", numId,
      "— token state is ambiguous; supplier should retry or contact Axiom if error persists:", tokenErr
    );
    return NextResponse.json(
      {
        error:
          "Temporary service error while processing your signing request. " +
          "Please try again. If the error persists, contact agreements@axiomglobal.com.",
      },
      { status: 500 }
    );
  }
  if (!tokenCheck.consumed) {
    // L-87: Distinguish the M-18 failure scenario — token was consumed but finalization failed.
    // "token_consumed_signing_failed" means a prior attempt consumed the token but never finished;
    // the supplier needs a link reset, not an "Already signed" message which implies success.
    if (tokenCheck.reason === "token_consumed_signing_failed") {
      return NextResponse.json(
        {
          error:
            "Your signing link has already been used but the agreement could not be finalized. " +
            "Please contact Axiom Global Technologies at agreements@axiomglobal.com for assistance.",
        },
        { status: 409 }
      );
    }
    const status = tokenCheck.reason === "already_signed" ? 409 : 403;
    return NextResponse.json({ error: tokenCheck.reason ?? "Invalid signing token" }, { status });
  }

  // M-18: Wrap all post-token-consumption work in a try/catch.
  // Once atomicConsumeSigningToken succeeds the token is permanently consumed.
  // Any unhandled error below leaves the agreement stuck (pending, token used, no document).
  // Catching it here surfaces the failure in logs with the submission ID and tells the
  // supplier how to get their link reset, rather than returning a generic 500.
  try {

  const ip = extractClientIp(req.headers);
  const ua = req.headers.get("user-agent") ?? "unknown";
  const sessionId = randomUUID();
  // M-10: Use the server-generated timestamp as the authoritative consent time.
  // The client-supplied consentedAt is accepted for backwards compatibility but ignored.
  const now = new Date();

  const address = [
    sub.addressLine1,
    sub.addressLine2?.trim() || null,
    `${sub.city}, ${sub.addressState} ${sub.zip}`,
  ].filter(Boolean).join(", ");

  // Agreement date = server-authoritative signing date (same now already used for consent timestamp)
  // L-121: Use UTC methods for consistency with the SSA year prefix (L-120), signed_at,
  // consented_at, and all audit event timestamps. On UTC servers (Azure Linux default) the
  // result is identical to local-time methods; on non-UTC servers the local date could differ
  // from the UTC date for signings near midnight, producing an agreement whose execution date
  // mismatches the SSA year prefix and all stored timestamps.
  const agreementDate = `${String(now.getUTCMonth() + 1).padStart(2, "0")}/${String(now.getUTCDate()).padStart(2, "0")}/${now.getUTCFullYear()}`;

  // Generate signed DOCX
  const signedDocx = fillTemplate({
    companyName: sub.companyName,
    stateOfIncorporation: sub.stateOfIncorporation,
    fein: sub.fein,
    dateOfIncorporation: sub.dateOfIncorporation,
    address,
    yearOfIncorporation: sub.dateOfIncorporation.slice(-4),
    ssaNumber: sub.ssaNumber,
    signatoryName: sub.signatoryName,
    signatoryTitle: sub.signatoryTitle,
    agreementDate,
    supplierSignature: trimmedTypedName,
    // L-55: Read counter-signatory name from environment so it can be updated via
    // Azure App Service Application Settings without a code change or redeployment.
    axiomSignature: process.env.AXIOM_COUNTERSIGNATORY_NAME ?? "Mohit Arora",
  });

  // Hash the pre-cert document bytes — embedded inside the audit certificate page
  // so the pre-cert content is bound to the audit chain (see M-16 for the separate
  // stored-document hash computed from finalDocx below).
  const docHash = sha256Hex(signedDocx);
  const docByteSize = signedDocx.length;

  // ── Audit event: consent_given ──────────────────────────────────────────────
  // L-77: Add .catch(() => null) — if getLastAuditEventHash throws (transient DB error),
  // the signing token has already been consumed by atomicConsumeSigningToken above. Without
  // the catch, M-18 fires and the supplier's link is burned. Falling back to null (genesis
  // hash) allows signing to continue with a chain break that can be investigated server-side,
  // rather than leaving the agreement permanently stuck. Same pattern as submit-metadata.
  const prevHash1 = await getLastAuditEventHash(numId).catch(() => null);
  const consentPayload: AuditEventPayload = {
    eventType: "consent_given",
    agreementId: numId,
    inviteId: sub.inviteTokenId ?? null,
    actorEmail: sub.signatoryEmail,
    actorRole: "supplier",
    ipAddress: ip,
    userAgent: ua,
    eventTimestamp: now.toISOString(),
    // L-25: Use canonical consent length — both are verified equal when trimmed (H-9)
    // but expectedConsent is the authoritative stored form.
    metadata: { consentTextLength: expectedConsent.length },
  };
  const consentHash = computeEventHash(prevHash1, consentPayload);
  // M-28: Track the last successfully stored event hash across the full chain.
  // Extended from L-71's pattern (axiom_countersigned) to cover consent_given and
  // signature_submitted. If any audit write fails, the chain pointer stays at the last
  // stored event and signing continues rather than burning the link irrecoverably.
  // A chain break is logged for manual investigation and is recoverable; a burned signing
  // link is not (requires manual DB reset of signing_token_used_at).
  let lastStoredChainHash: string | null = prevHash1;
  try {
    await logAuditEvent({
      agreementId: numId, inviteId: sub.inviteTokenId ?? null,
      eventType: "consent_given",
      actorEmail: sub.signatoryEmail, actorRole: "supplier",
      ipAddress: ip, userAgent: ua,
      eventTimestamp: now,
      metadata: { consentTextLength: expectedConsent.length },
      previousEventHash: prevHash1, eventHash: consentHash,
    });
    // M-28: Only advance the chain pointer when the event was actually persisted.
    lastStoredChainHash = consentHash;
  } catch (auditErr) {
    console.error(
      "[sign] Failed to log consent_given audit event for agreement", numId,
      "— continuing; audit chain gap requires manual investigation:", auditErr
    );
    // M-28: lastStoredChainHash stays at prevHash1 so signature_submitted's
    // previousEventHash correctly refers to the last event IS in the DB.
  }

  // ── Audit event: signature_submitted ────────────────────────────────────────
  const sigMetadata = {
    signingSessionId: sessionId,
    typedNameLength: trimmedTypedName.length,
    signatureMode,
    drawnSignatureByteSize: supplierSignaturePng?.length ?? null,
  };
  const sigPayload: AuditEventPayload = {
    eventType: "signature_submitted",
    agreementId: numId,
    inviteId: sub.inviteTokenId ?? null,
    actorEmail: sub.signatoryEmail,
    actorRole: "supplier",
    ipAddress: ip,
    userAgent: ua,
    eventTimestamp: now.toISOString(),
    metadata: sigMetadata,
  };
  // M-28: Compute sigHash from lastStoredChainHash (not consentHash directly) so the
  // hash chain is verifiable even when consent_given failed to persist.
  const sigHash = computeEventHash(lastStoredChainHash, sigPayload);
  try {
    await logAuditEvent({
      agreementId: numId, inviteId: sub.inviteTokenId ?? null,
      eventType: "signature_submitted",
      actorEmail: sub.signatoryEmail, actorRole: "supplier",
      ipAddress: ip, userAgent: ua,
      eventTimestamp: now,
      metadata: sigMetadata,
      previousEventHash: lastStoredChainHash, eventHash: sigHash,
    });
    // M-28: Only advance the chain pointer when the event was actually persisted.
    lastStoredChainHash = sigHash;
  } catch (auditErr) {
    console.error(
      "[sign] Failed to log signature_submitted audit event for agreement", numId,
      "— continuing; audit chain gap requires manual investigation:", auditErr
    );
    // M-28: lastStoredChainHash stays at its current value so axiom_countersigned's
    // previousEventHash correctly refers to the last event IS in the DB.
  }

  // ── Audit event: axiom_countersigned ────────────────────────────────────────
  // M-25: Record who countersigned on Axiom's behalf and when. The countersignatory
  // name is embedded in the DOCX by fillTemplate(), but without this audit event the
  // chain contains no evidence of Axiom's assent — only the supplier's. Under ESIGN Act
  // evidentiary standards, both parties' assent should be demonstrable from the audit record.
  // This event chains from the last stored signing event and its hash becomes the
  // previousEventHash for document_finalized.
  // L-89: ipAddress and userAgent are set to null — the countersignature is automated
  // (server-side) and the values extracted from the signing HTTP request belong to the
  // SUPPLIER's browser session, not an Axiom network connection. Recording the supplier's
  // IP under actorRole: "axiom" misleads any auditor examining the chain. Since no human
  // from Axiom made a network request for this event, null is the correct value.
  const axiomPayload: AuditEventPayload = {
    eventType: "axiom_countersigned",
    agreementId: numId,
    inviteId: sub.inviteTokenId ?? null,
    actorEmail: null,
    actorRole: "axiom",
    ipAddress: null,
    userAgent: null,
    eventTimestamp: now.toISOString(),
    metadata: { countersignatoryName: process.env.AXIOM_COUNTERSIGNATORY_NAME ?? "Mohit Arora" },
  };
  // M-28: Compute axiomHash from lastStoredChainHash so the chain is verifiable even when
  // earlier events (consent_given or signature_submitted) failed to persist.
  // L-71: Using lastStoredChainHash here (not a hardcoded sigHash) ensures document_finalized
  // can always find its predecessor in the DB, regardless of which events were stored.
  const axiomHash = computeEventHash(lastStoredChainHash, axiomPayload);
  // Wrap in its own try/catch — if this DB write fails, finalization should still proceed.
  // The missing event is logged for manual investigation; the document is not yet saved.
  try {
    await logAuditEvent({
      agreementId: numId, inviteId: sub.inviteTokenId ?? null,
      eventType: "axiom_countersigned",
      actorEmail: null, actorRole: "axiom",
      // L-89: null for both — this is an automated server-side event; supplier's IP/UA
      // must not be recorded under actorRole: "axiom" (see axiomPayload comment above).
      ipAddress: null, userAgent: null,
      eventTimestamp: now,
      metadata: { countersignatoryName: process.env.AXIOM_COUNTERSIGNATORY_NAME ?? "Mohit Arora" },
      previousEventHash: lastStoredChainHash, eventHash: axiomHash,
    });
    // L-71: Only advance the chain pointer when the event was actually persisted.
    lastStoredChainHash = axiomHash;
  } catch (auditErr) {
    console.error(
      "[sign] Failed to log axiom_countersigned audit event for agreement", numId,
      "— continuing with finalization; audit chain gap requires manual investigation:", auditErr
    );
    // L-71: lastStoredChainHash stays at its current value so document_finalized's
    // previousEventHash correctly refers to the last event IS in the DB.
  }

  // ── Pre-compute document_finalized hash so it can go in the audit cert ──────
  // M-19: pass the originating invite ID so the signing half of the audit chain is
  // traceable back to the invite, not just the submission.
  // L-27: field renamed preCertDocumentSha256 — the value is the pre-certificate hash,
  // not the final stored document hash (which is finalDocHash / document_sha256_hash in DB).
  // M-25: finalizedPayload chains from axiom_countersigned when it was stored;
  // L-71: falls back to sigHash (last stored event) when axiom_countersigned write failed.
  // L-90: actorEmail set to null for automated system events — "system" is not a valid email
  // address and is inconsistent with how other automated events (axiom_countersigned,
  // invite_email_sent) record actorEmail: null. Storing a non-email string in actor_email
  // can confuse verification tooling or reporting queries that treat the column as an address.
  // L-95: ipAddress and userAgent set to null — document_finalized is an automated server-side
  // event (actorRole: "system"). The supplier's IP/UA are already captured in the preceding
  // consent_given and signature_submitted events. Recording the supplier's network details
  // under a "system" actor event is inconsistent with all other automated events
  // (invite_email_sent, document_generated, axiom_countersigned all have null IP/UA) and
  // could mislead an auditor examining the chain about the origin of the "system" action.
  const finalizedPayload: AuditEventPayload = {
    eventType: "document_finalized",
    agreementId: numId,
    inviteId: sub.inviteTokenId ?? null,
    actorEmail: null,
    actorRole: "system",
    ipAddress: null,
    userAgent: null,
    eventTimestamp: now.toISOString(),
    metadata: { preCertDocumentSha256: docHash, preCertDocumentByteSize: docByteSize },
  };
  // L-71: Use lastStoredChainHash (axiomHash if stored, sigHash if axiom_countersigned
  // failed) so the computed hash is consistent with what's actually in the DB.
  const finalizedHash = computeEventHash(lastStoredChainHash, finalizedPayload);

  // ── Append audit certificate ─────────────────────────────────────────────────
  // L-21: Use the server-canonical consent text (expectedConsent) rather than
  // body.consentText — both are verified equal when trimmed (H-9), but the canonical
  // form is more defensible in legal proceedings than a whitespace-variant from the client.
  const finalDocx = appendAuditCertificate(signedDocx, {
    agreementId: numId,
    ssaNumber: sub.ssaNumber,
    signerName: trimmedTypedName,
    signerEmail: sub.signatoryEmail,
    signerTitle: sub.signatoryTitle,
    companyName: sub.companyName,
    signedAt: now.toISOString(),
    ipAddress: ip,
    userAgent: ua,
    consentText: expectedConsent,
    documentSha256: docHash,
    finalAuditHash: finalizedHash,
  });

  // M-16: Hash the FINAL document (including audit cert) — this is what is stored in the
  // DB column. The pre-cert hash (docHash) is embedded in the audit cert for chain binding;
  // finalDocHash covers the full stored bytes so integrity verification always succeeds.
  const finalDocHash = sha256Hex(finalDocx);
  const finalDocByteSize = finalDocx.length;

  // L-44: Replace all non-alphanumeric characters (not just whitespace) with hyphens so the
  // attachment filename is safe across all email clients and operating systems. Characters like
  // / \ : * ? " < > | in a supplier-controlled company name could break Content-Disposition
  // parsing or cause "invalid filename" errors when the recipient saves the attachment.
  const filename = `AGT-SSA-${sub.ssaNumber}-${sub.companyName.replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase()}.docx`;

  // ── Save to DB ────────────────────────────────────────────────────────────────
  // M-11: inviteTokenId removed from this call — was hardcoded null and was silently
  // overwriting the invite association set at submission time. See FinalizeDocumentParams.
  await finalizeSignedDocument({
    id: numId,
    docxBuffer: finalDocx,
    filename,
    consentGiven: true,
    // L-21: Store the server-canonical consent text, not the client-submitted form.
    consentTextExact: expectedConsent,
    consentedAt: now,
    signerIp: ip,
    signerUserAgent: ua,
    signingSessionId: sessionId,
    signedAt: now,
    documentSha256Hash: finalDocHash,
    documentByteSize: finalDocByteSize,
    supplierSignaturePng,
    signatureMode,
  });

  // ── Log document_finalized (use pre-computed hash) ────────────────────────────
  // M-23: Wrap in its own try/catch — finalizeSignedDocument already succeeded, so the
  // document IS saved. A transient DB error here must not propagate to the M-18 catch and
  // return 500, which would give the supplier a false failure while the agreement is actually
  // complete. Log the audit gap for manual investigation and continue to email delivery.
  try {
    await logAuditEvent({
      agreementId: numId, inviteId: sub.inviteTokenId ?? null,
      eventType: "document_finalized",
      // L-90: actorEmail: null for system events — consistent with axiom_countersigned pattern
      // L-95: ipAddress/userAgent: null — automated system event; supplier's IP/UA are
      // already captured in consent_given and signature_submitted events.
      actorEmail: null, actorRole: "system",
      ipAddress: null, userAgent: null,
      eventTimestamp: now,
      // L-27: preCertDocumentSha256 distinguishes this from the stored document hash
      // M-25: previousEventHash is axiomHash (axiom_countersigned) when stored
      // L-71: falls back to sigHash (lastStoredChainHash) when axiom_countersigned write failed
      metadata: { preCertDocumentSha256: docHash, preCertDocumentByteSize: docByteSize },
      previousEventHash: lastStoredChainHash, eventHash: finalizedHash,
    });
  } catch (auditErr) {
    // Document is saved and is_finalized=TRUE — audit chain is incomplete but the agreement
    // is valid. Log for manual remediation; do not block email delivery or return failure.
    console.error(
      "[sign] Failed to log document_finalized audit event for agreement", numId,
      "— document IS saved, audit chain gap requires manual investigation:", auditErr
    );
  }

  // ── Convert to PDF for vendor delivery (tamper-proof copy) ───────────────────
  // Storage stays DOCX (we still need it for amendments and audit cert chaining),
  // but the copy the supplier receives is a flattened PDF so they cannot edit
  // the document post-execution. Falls back to DOCX delivery if conversion
  // fails — the ESIGN obligation is to deliver SOMETHING, and a DOCX copy is
  // still better than no copy.
  let attachmentBuffer: Buffer = finalDocx;
  let attachmentFilename: string = filename;
  let deliveredFormat: "pdf" | "docx" = "docx";
  try {
    const pdfBytes = await convertDocxToPdf(finalDocx);
    attachmentBuffer = pdfBytes;
    attachmentFilename = filename.replace(/\.docx$/i, "") + ".pdf";
    deliveredFormat = "pdf";
  } catch (pdfErr) {
    console.error(
      "[sign] PDF conversion failed for agreement", numId,
      "— falling back to DOCX delivery. Investigate LibreOffice install / LIBREOFFICE_PATH:", pdfErr
    );
  }

  // ── Deliver executed copy to signer (ESIGN Act requirement; best-effort) ─────
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL ?? "https://portal.axiomglobal.com";
  // ESIGN copy delivery — best-effort, via the portal's Microsoft Graph sender.
  // The agreement is already finalized; a delivery failure is logged, not fatal
  // (the signer can also download the executed copy from their Agreements list).
  const esignEmail = await sendAcaEmail({
    to: sub.signatoryEmail,
    subject: `Your executed Supplier Services Agreement — AGT-SSA-${sub.ssaNumber}`,
    attachment: {
      name: attachmentFilename,
      contentType:
        deliveredFormat === "pdf"
          ? "application/pdf"
          : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      bytes: attachmentBuffer,
    },
    html: `
      <div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:32px 24px">
        <img src="${baseUrl}/axiom-logo.png" alt="Axiom" style="height:36px;margin-bottom:24px" />
        <h2 style="font-size:20px;font-weight:700;color:#111;margin:0 0 12px">Your Executed Agreement</h2>
        <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 16px">
          Thank you for completing the Supplier Services Agreement with Axiom Global Technologies.
          A fully executed copy is attached to this email for your records.
        </p>
        <table style="width:100%;border-collapse:collapse;font-size:14px;color:#444;margin:0 0 24px">
          <tr><td style="padding:6px 0;font-weight:600;width:140px">Agreement</td><td>AGT-SSA-${he(sub.ssaNumber)}</td></tr>
          <tr><td style="padding:6px 0;font-weight:600">Company</td><td>${he(sub.companyName)}</td></tr>
          <tr><td style="padding:6px 0;font-weight:600">Signed by</td><td>${he(trimmedTypedName)} (${he(sub.signatoryTitle)})</td></tr>
          <tr><td style="padding:6px 0;font-weight:600">Date</td><td>${now.toUTCString()}</td></tr>
        </table>
        <p style="color:#888;font-size:12px;margin:0">
          Please retain this email and attachment for your records.
          If you have any questions, contact <a href="mailto:info@axiomglobal.com" style="color:#5C3D99">info@axiomglobal.com</a>.
        </p>
      </div>
    `,
  });
  if (!esignEmail.ok) {
    // Document is already saved (is_finalized=TRUE). The signer may not have received
    // their ESIGN copy by email, but can download it from their Agreements list.
    console.error(
      "[sign] ESIGN copy delivery failed for agreement", numId,
      "(format=", deliveredFormat, "):", esignEmail.error
    );
  } else {
    console.log(
      "[sign] ESIGN copy delivered for agreement", numId,
      "format=", deliveredFormat, "filename=", attachmentFilename
    );
  }

  // ── P4: compliance handoff (non-fatal) ───────────────────────────────────────
  // If this signing belongs to a portal vendor, record the executed agreement as
  // an APPROVED compliance-document version (feeds the invoice-eligibility gate).
  // The signature is already legally complete; a handoff failure is logged and
  // left for a reconcile retry (compliance_document_id stays null). Idempotent
  // on the document checksum backend-side, so retries are safe.
  if (sub.vendorId) {
    try {
      const result = await handoffSignedAgreement({
        vendorId: sub.vendorId,
        agreementType: "SSA",
        agreementNumber: `AGT-SSA-${sub.ssaNumber}`,
        signedAt: now.toISOString(),
        documentSha256: finalDocHash,
        sourceSubmissionId: numId,
        fileName: attachmentFilename,
        contentType:
          deliveredFormat === "pdf"
            ? "application/pdf"
            : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        fileBytes: attachmentBuffer,
      });
      if (result.ok) {
        await setComplianceDocumentId(numId, result.documentId ?? null).catch(() => {});
      } else {
        console.error("[sign] compliance handoff failed for agreement", numId, result.status, result.error);
      }
    } catch (handoffErr) {
      console.error("[sign] compliance handoff threw for agreement", numId, handoffErr);
    }
  }

  return NextResponse.json({ ok: true });

  } catch (err) {
    // M-18: Token was consumed before this error occurred — the agreement is stuck.
    // Log with submission ID so operations can manually reset signing_token_used_at.
    console.error(
      "[sign] Fatal error after token consumption for agreement", numId,
      "— signing_token_used_at is set, manual DB reset required:", err
    );
    return NextResponse.json(
      {
        error:
          "Signing failed due to a server error. Your signing link has been consumed. " +
          "Please contact Axiom Global Technologies at agreements@axiomglobal.com for assistance.",
      },
      { status: 500 }
    );
  }
}
