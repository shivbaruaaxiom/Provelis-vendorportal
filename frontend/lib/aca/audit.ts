import { createHash } from "crypto";

export type AuditEventType =
  | "invite_created"
  | "invite_email_sent"
  | "invite_opened"
  | "metadata_submitted"
  | "document_generated"
  // L-114: Added signing_link_sent — records that the non-self-signatory signing
  // link email was successfully delivered. Emitted from app/api/submit-metadata/route.ts
  // inside the .then() block after confirming no Resend API-level error. Provides
  // chain-of-custody evidence that the signatory received their link.
  | "signing_link_sent"
  // L-79: Added sign_page_loaded — records that the signer was presented with
  // the filled agreement document for review. Emitted from app/sign/[id]/page.tsx
  // after successful fillTemplate so the audit chain includes a server-side record
  // of document presentation before consent_given.
  | "sign_page_loaded"
  | "consent_given"
  | "signature_submitted"
  | "document_finalized"
  | "axiom_countersigned"
  | "pdf_downloaded";

export interface AuditEventPayload {
  eventType: AuditEventType;
  agreementId: number | null;
  inviteId: number | null;
  actorEmail: string | null;
  actorRole: "supplier" | "axiom" | "system";
  ipAddress: string | null;
  userAgent: string | null;
  eventTimestamp: string; // ISO UTC
  metadata: Record<string, unknown>;
}

export function computeEventHash(
  previousHash: string | null,
  payload: AuditEventPayload
): string {
  // M-20: Replace the broken array-replacer with a recursive deep-sort replacer so
  // ALL keys at every nesting level are serialised in deterministic alphabetical order.
  // The previous approach (Object.keys(payload).sort() as the second argument) used
  // the top-level key array as an *allowlist* for JSON.stringify — nested objects were
  // only serialised for keys whose names appeared in that top-level list. Because no
  // metadata keys (ssaNumber, companyName, consentTextLength, …) match top-level
  // AuditEventPayload key names, metadata was serialised as {} for every event. Every
  // computed hash was therefore identical to what it would be with an empty metadata
  // object, providing zero tamper-evidence for metadata content.
  //
  // VERSIONING NOTE: Events created after this fix use hash algorithm version 2
  // (hash_algorithm_version = 2 in agreement_audit_events). Pre-existing rows retain
  // the DEFAULT of 1 (old algorithm). Verification tooling must consult the
  // hash_algorithm_version column to determine which algorithm to apply per event.
  function deepSortReplacer(_key: string, value: unknown): unknown {
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      const sorted: Record<string, unknown> = {};
      for (const k of Object.keys(value as Record<string, unknown>).sort()) {
        sorted[k] = (value as Record<string, unknown>)[k];
      }
      return sorted;
    }
    return value;
  }
  const canonical = JSON.stringify(payload, deepSortReplacer);
  const input = (previousHash ?? "GENESIS") + canonical;
  return createHash("sha256").update(input, "utf8").digest("hex");
}

export function buildConsentText(params: {
  signerName: string;
  companyName: string;
  ssaNumber: string;
}): string {
  return (
    `I, ${params.signerName}, on behalf of ${params.companyName}, consent to conduct ` +
    `this transaction electronically. I agree that my typed name constitutes my legally ` +
    `binding electronic signature for Supplier Services Agreement AGT-SSA-${params.ssaNumber}, ` +
    `and that this electronic signature is the legal equivalent of my handwritten signature. ` +
    `I have read and agree to the terms of this agreement.`
  );
}

// L-136: Use a structural interface rather than the concrete `Headers` Fetch API type.
// In route handlers, req.headers (NextRequest) satisfies this interface directly.
// In server components, headers() from next/headers returns ReadonlyHeaders, which also
// satisfies this interface but is a different TypeScript nominal type — the old `Headers`
// annotation required `as unknown as Headers` double-casts at every server-component call
// site (e.g. app/sign/[id]/page.tsx). The structural type eliminates those casts without
// changing the runtime behaviour of the function.
export function extractClientIp(headers: { get(name: string): string | null }): string {
  const xff = headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  const realIp = headers.get("x-real-ip");
  if (realIp) return realIp.trim();
  return "unknown";
}

export function sha256Hex(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}
