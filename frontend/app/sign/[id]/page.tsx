import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { getSubmissionForSigning, ensureTable, validateSigningToken, logAuditEvent, getLastAuditEventHash, getTemplateDocx } from "@/lib/aca/db";
import { fillTemplate } from "@/lib/aca/fillTemplate";
import { fillTemplateBytes } from "@/lib/aca/fillTemplateBytes";
import { computeEventHash, extractClientIp, type AuditEventPayload } from "@/lib/aca/audit";
import SignatureCapture from "./SignatureCapture";
import DocxPreview from "./DocxPreview";
import { LockIcon, AlertIcon, CheckCircleIcon } from "@/components/aca/Icon";

function StatusCard({
  variant, title, children,
}: {
  variant: "lock" | "warn" | "success";
  title: string;
  children: React.ReactNode;
}) {
  const palette =
    variant === "success" ? { bg: "bg-[var(--green-soft)]",  text: "text-[var(--green)]" } :
    variant === "warn"    ? { bg: "bg-[var(--orange-soft)]", text: "text-[var(--orange)]" } :
                            { bg: "bg-[var(--brand-soft)]",  text: "text-[var(--brand-bright)]" };
  const Icon = variant === "success" ? CheckCircleIcon : variant === "warn" ? AlertIcon : LockIcon;
  return (
    <div className="min-h-screen bg-[var(--background)] flex items-center justify-center px-6">
      <div className="ax-card-elev max-w-md w-full text-center space-y-4 px-8 py-10">
        <div className={`mx-auto w-12 h-12 rounded-full ${palette.bg} ${palette.text} inline-flex items-center justify-center`}>
          <Icon size={24} />
        </div>
        <h2 className="text-[17px] font-semibold">{title}</h2>
        <div className="text-[13px] text-[var(--foreground-soft)] leading-relaxed">{children}</div>
      </div>
    </div>
  );
}

export const dynamic = "force-dynamic";

export default async function SignPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ signingToken?: string }>;
}) {
  const { id } = await params;
  const { signingToken } = await searchParams;
  const numId = parseInt(id, 10);
  if (isNaN(numId)) notFound();

  // L-82: Wrap early DB calls in try/catch — if ensureTable or getSubmissionForSigning
  // throws due to a transient DB outage, the Next.js server component would otherwise
  // propagate the error as an unhandled exception, rendering a generic framework error page
  // with no submission ID in any log and no contact guidance for the supplier.
  // L-40 wrapped fillTemplate; this extends the same defensive pattern to the DB calls
  // that precede it.
  let sub: Awaited<ReturnType<typeof getSubmissionForSigning>> | null = null;
  try {
    await ensureTable();
    sub = await getSubmissionForSigning(numId);
  } catch (err) {
    console.error("[sign/page] DB error during page setup for submission id=", numId, err);
    return (
      <StatusCard variant="warn" title="Temporary service error">
        We encountered a temporary error loading your agreement. Please try refreshing the
        page. If this continues, contact{" "}
        <a href="mailto:agreements@axiomglobal.com" className="underline text-[#5C3D99]">
          agreements@axiomglobal.com
        </a>{" "}
        for assistance.
      </StatusCard>
    );
  }
  if (!sub) notFound();

  // Already signed — show confirmation regardless of token
  if (sub.status === "completed") {
    return (
      <StatusCard variant="success" title="Agreement Already Signed">
        Agreement <span className="font-semibold text-[var(--brand)] tabular-nums">AGT-SSA-{sub.ssaNumber}</span> has been fully executed.
      </StatusCard>
    );
  }

  // Validate the one-time signing token
  // L-109: Also guard typeof !== 'string' — Next.js searchParams can return a string[] when
  // the same key appears more than once in the URL (e.g. ?signingToken=a&signingToken=b).
  // The TypeScript annotation narrows the type to string | undefined, but the runtime value
  // can still be an array. An array value would:
  //   (1) pass the length > 128 check (array.length is at most 2 for a doubled param)
  //   (2) reach validateSigningToken where Buffer.from(token) is called with a string[]
  //       argument, producing garbage bytes and a spurious invalid_token result with no
  //       useful log entry. A typeof guard converts this to the clean "Invalid signing link"
  //       path — the same outcome, but with correct control flow and no type confusion.
  if (!signingToken || typeof signingToken !== 'string') {
    return (
      <StatusCard variant="lock" title="Invalid Signing Link">
        This link is missing a signing token. Please use the link from your original
        invitation email or contact Axiom for a new invite.
      </StatusCard>
    );
  }

  // L-69: Cap signingToken length before calling validateSigningToken — mirrors L-60 which
  // caps body.signingToken in the API route. Tokens are always 64-char hex strings; an
  // overlong URL parameter would create an oversized Buffer in the timing-safe comparison
  // inside validateSigningToken. A 128-char cap is double the expected length.
  if (signingToken.length > 128) {
    return (
      <StatusCard variant="lock" title="Invalid Signing Link">
        This signing link is not valid. Please use the original link from your invitation
        email or contact Axiom for a new invite.
      </StatusCard>
    );
  }

  // L-82: Also wrap validateSigningToken — same transient-DB-error concern as above.
  let tokenCheck: Awaited<ReturnType<typeof validateSigningToken>>;
  try {
    tokenCheck = await validateSigningToken(numId, signingToken);
  } catch (err) {
    console.error("[sign/page] DB error during token validation for submission id=", numId, err);
    return (
      <StatusCard variant="warn" title="Temporary service error">
        We encountered a temporary error validating your signing link. Please try refreshing.
        If this continues, contact{" "}
        <a href="mailto:agreements@axiomglobal.com" className="underline text-[#5C3D99]">
          agreements@axiomglobal.com
        </a>{" "}
        for assistance.
      </StatusCard>
    );
  }
  if (!tokenCheck.valid) {
    // M-30: Distinguish the M-18 failure state from a completed agreement.
    // "token_consumed_signing_failed" means the token was atomically consumed but
    // finalizeSignedDocument (or a step after it) failed — the agreement is NOT complete.
    // Showing "Agreement already signed" is incorrect and deprives the supplier of the
    // contact guidance they need to get their link reset. L-87 applied the same fix to
    // the API route's atomicConsumeSigningToken; this extends it to the page-render path.
    if (tokenCheck.reason === "token_consumed_signing_failed") {
      return (
        <StatusCard variant="warn" title="Signing incomplete — please contact Axiom">
          Your signing link was used but the agreement could not be finalized due to a server error.
          Please contact{" "}
          <a href="mailto:agreements@axiomglobal.com" className="underline text-[#5C3D99]">
            agreements@axiomglobal.com
          </a>{" "}
          for assistance — we can reset your link so you can complete signing.
        </StatusCard>
      );
    }
    const isUsed = tokenCheck.reason === "already_signed";
    return (
      <StatusCard
        variant={isUsed ? "success" : "lock"}
        title={isUsed ? "Agreement Already Signed" : "Invalid Signing Link"}
      >
        {isUsed
          ? <>Agreement <span className="font-semibold text-[var(--brand)] tabular-nums">AGT-SSA-{sub.ssaNumber}</span> has been fully executed. Check your email for a copy.</>
          : "This signing link is not valid. Please use the original link from your invitation email or contact Axiom for a new invite."}
      </StatusCard>
    );
  }

  const address = [
    sub.addressLine1,
    sub.addressLine2?.trim() || null,
    `${sub.city}, ${sub.addressState} ${sub.zip}`,
  ]
    .filter(Boolean)
    .join(", ");

  // Three rendering paths in priority order:
  //   1. Axiom-uploaded amendment DOCX (the staff revision overrides everything)
  //   2. Templated submission (Part B) — use the stored template DOCX and
  //      substitute {{key}} placeholders from sub.metadata
  //   3. Legacy hard-coded SSA — fill the original ssa-template.docx
  let docxBuffer: Buffer;
  if (sub.amendmentDocx) {
    docxBuffer = sub.amendmentDocx;
  } else if (sub.templateId) {
    try {
      const templateDocx = await getTemplateDocx(sub.templateId);
      if (!templateDocx) {
        throw new Error(`Template ${sub.templateId} not found (likely deleted after invite was sent)`);
      }
      const today = new Date();
      const agreementDate = `${String(today.getUTCMonth() + 1).padStart(2, "0")}/${String(today.getUTCDate()).padStart(2, "0")}/${today.getUTCFullYear()}`;
      docxBuffer = Buffer.from(
        fillTemplateBytes({
          docxBytes: templateDocx.data,
          values: {
            ...sub.metadata,
            // Auto-injected values the operator may use in their DOCX without
            // collecting from the supplier: ssaNumber, agreementDate, and
            // common derived strings.
            ssaNumber: sub.ssaNumber,
            agreementDate,
            address,
          },
        })
      );
    } catch (err) {
      console.error("[sign/page] fillTemplateBytes error for submission", numId, err);
      return (
        <StatusCard variant="warn" title="Document preparation error">
          We were unable to prepare your agreement for preview. Please contact Axiom Global
          Technologies at{" "}
          <a href="mailto:agreements@axiomglobal.com" className="underline text-[#5C3D99]">
            agreements@axiomglobal.com
          </a>{" "}
          for assistance, quoting agreement <span className="font-semibold text-[var(--brand)] tabular-nums">AGT-SSA-{sub.ssaNumber}</span>.
        </StatusCard>
      );
    }
  } else {
    try {
      const today = new Date();
      // L-121: Use UTC methods for consistency with L-120 (nextSsaNumber uses getUTCFullYear)
      // and with all stored timestamps (signed_at, consented_at, audit event_timestamps are UTC).
      const agreementDate = `${String(today.getUTCMonth() + 1).padStart(2, "0")}/${String(today.getUTCDate()).padStart(2, "0")}/${today.getUTCFullYear()}`;
      docxBuffer = fillTemplate({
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
      });
    } catch (err) {
      console.error("[sign/page] fillTemplate error for submission", numId, err);
      return (
        <StatusCard variant="warn" title="Document preparation error">
          We were unable to prepare your agreement for preview. Please contact Axiom Global
          Technologies at{" "}
          <a href="mailto:agreements@axiomglobal.com" className="underline text-[#5C3D99]">
            agreements@axiomglobal.com
          </a>{" "}
          for assistance, quoting agreement <span className="font-semibold text-[var(--brand)] tabular-nums">AGT-SSA-{sub.ssaNumber}</span>.
        </StatusCard>
      );
    }
  }

  // Base64-encode the DOCX so it can be passed to the client renderer.
  // docx-preview reads the raw bytes and reproduces page layout, fonts,
  // margins and wrapping with much higher fidelity than mammoth's HTML.
  const docxBase64 = docxBuffer.toString("base64");

  // L-79: Emit sign_page_loaded audit event — records that the signer was presented
  // with the filled agreement document for review. Without this event the chain jumps
  // directly from document_generated (emitted at metadata-submission time, before DOCX
  // bytes exist) to consent_given (emitted during the signing API call), leaving no
  // server-side record of when the document was presented or that the signer had a
  // meaningful opportunity to review it before signing.
  // Wrap in try/catch so a transient DB error does not block page rendering — the
  // audit gap is logged and recoverable; blocking the signer's page is not acceptable.
  // Because consent_given's sign route calls getLastAuditEventHash(numId) to find its
  // predecessor, sign_page_loaded automatically chains into the consent chain when stored.
  try {
    const reqHeaders = await headers();
    // L-136: No cast needed — extractClientIp now accepts the structural
    // { get(name): string | null } interface that ReadonlyHeaders satisfies.
    const signPageIp = extractClientIp(reqHeaders);
    const signPageUa = reqHeaders.get("user-agent") ?? "unknown";
    const prevHashForPage = await getLastAuditEventHash(numId).catch(() => null);
    // L-92: Compute a single timestamp for both the hash payload and the DB insert.
    // Previously two separate new Date() calls were made — one for eventTimestamp in the
    // AuditEventPayload used for hashing, and another passed to logAuditEvent for the DB
    // insert. The stored event_timestamp could differ from the hashed eventTimestamp by
    // milliseconds, making the hash permanently unverifiable from stored data.
    const signPageNow = new Date();
    const pageLoadPayload: AuditEventPayload = {
      eventType: "sign_page_loaded",
      agreementId: numId,
      inviteId: sub.inviteTokenId ?? null,
      actorEmail: sub.signatoryEmail,
      actorRole: "supplier",
      ipAddress: signPageIp,
      userAgent: signPageUa,
      eventTimestamp: signPageNow.toISOString(),
      metadata: { ssaNumber: sub.ssaNumber },
    };
    const pageLoadHash = computeEventHash(prevHashForPage, pageLoadPayload);
    await logAuditEvent({
      agreementId: numId,
      inviteId: sub.inviteTokenId ?? null,
      eventType: "sign_page_loaded",
      actorEmail: sub.signatoryEmail,
      actorRole: "supplier",
      ipAddress: signPageIp,
      userAgent: signPageUa,
      eventTimestamp: signPageNow,
      metadata: { ssaNumber: sub.ssaNumber },
      previousEventHash: prevHashForPage,
      eventHash: pageLoadHash,
    });
  } catch (auditErr) {
    console.error(
      "[sign/page] Failed to log sign_page_loaded audit event for agreement", numId,
      "— continuing with page render; audit chain gap requires investigation:", auditErr
    );
  }

  return (
    <div className="min-h-screen bg-[var(--background)]">
      <header className="ax-glass sticky top-0 z-30">
        <div className="flex items-center gap-4 px-6 h-14">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/axiom-logo.png" alt="Axiom Global Technologies" className="h-8 w-auto" />
          <div className="h-5 w-px bg-[var(--border)]" aria-hidden="true" />
          <div className="flex items-center gap-3">
            <span className="ax-mono text-[12px] text-[var(--brand)] font-semibold">AGT-SSA-{sub.ssaNumber}</span>
            <span className="text-[var(--foreground-faint)]">·</span>
            <span className="text-[13px] text-[var(--foreground)]">{sub.companyName}</span>
          </div>
          <div className="flex-1" />
          <span className="ax-pill bg-[var(--brand-soft)] text-[var(--brand-deep)] border-[var(--brand-bright)]/40">
            Awaiting signature
          </span>
        </div>
        {/* Brand stripe motif */}
        <div className="ax-stripe">
          <div className="bg-[#5C3D99]" />
          <div className="bg-[#4F6DEF]" />
          <div className="bg-[#7AB648]" />
          <div className="bg-[#E8B84B]" />
          <div className="bg-[#FF930E]" />
          <div className="bg-[#610862]" />
        </div>
      </header>

      <main className="max-w-[1100px] mx-auto px-6 py-6 grid grid-cols-1 lg:grid-cols-[1fr_280px] gap-6">
        <div className="space-y-5">
          {/* Step 1 — Review */}
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <span className="ax-num text-[12px] text-[var(--brand-bright)] w-5 text-center">01</span>
              <span className="ax-label">Review the agreement</span>
            </div>
            <div className="ax-card overflow-hidden">
              <div className="px-3 py-2 border-b border-[var(--border)] flex items-center justify-between bg-[var(--background-elev)]">
                <span className="text-[12px] text-[var(--foreground-soft)]">Document preview</span>
                <span className="ax-mono text-[11px] text-[var(--foreground-mute)]">read-only · v{sub.amendmentDocx ? "revision" : "1"}</span>
              </div>
              <div className="overflow-auto max-h-[72vh] bg-[#E8E2EC] p-5">
                <DocxPreview docxBase64={docxBase64} />
              </div>
            </div>
          </div>

          {/* Step 2 — Sign */}
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <span className="ax-num text-[12px] text-[var(--brand-bright)] w-5 text-center">02</span>
              <span className="ax-label">Sign electronically</span>
            </div>

            <SignatureCapture
              submissionId={numId}
              signatoryName={sub.signatoryName}
              signatoryTitle={sub.signatoryTitle}
              companyName={sub.companyName}
              ssaNumber={sub.ssaNumber}
              signatoryEmail={sub.signatoryEmail}
              signingToken={signingToken}
            />
          </div>
        </div>

        {/* Right rail — signer summary, similar to Linear/Adobe Sign side panels */}
        <aside className="space-y-3 lg:sticky lg:top-20 lg:self-start">
          <div className="ax-card p-4 space-y-3">
            <p className="ax-label">Signer</p>
            <div>
              <p className="text-[13px] text-[var(--foreground)] font-medium">{sub.signatoryName}</p>
              <p className="text-[12px] text-[var(--foreground-mute)] ax-mono">{sub.signatoryEmail}</p>
            </div>
            <div className="h-px bg-[var(--border)]" />
            <div className="space-y-2 text-[12px]">
              <SidebarRow label="Company"      value={sub.companyName} />
              <SidebarRow label="Title"        value={sub.signatoryTitle} />
              <SidebarRow label="Agreement"    value={`AGT-SSA-${sub.ssaNumber}`} mono />
              <SidebarRow label="State of inc" value={sub.stateOfIncorporation} />
              <SidebarRow label="FEIN"         value={sub.fein} mono />
            </div>
          </div>

          <div className="ax-card p-4">
            <p className="ax-label mb-2">Verification</p>
            <ul className="space-y-2 text-[12px]">
              <li className="flex items-center gap-2 text-[var(--green)]">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12.5 9 17.5 20 6.5" /></svg>
                Signing link verified
              </li>
              <li className="flex items-center gap-2 text-[var(--green)]">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12.5 9 17.5 20 6.5" /></svg>
                Document hash sealed
              </li>
              <li className="flex items-center gap-2 text-[var(--green)]">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12.5 9 17.5 20 6.5" /></svg>
                Audit chain active
              </li>
            </ul>
          </div>

          <p className="ax-label text-center">ESIGN Act · UETA · 15 U.S.C. § 7001</p>
        </aside>
      </main>
    </div>
  );
}

function SidebarRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-[var(--foreground-mute)]">{label}</span>
      <span className={`text-[var(--foreground)] text-right truncate ${mono ? "ax-mono text-[11px]" : ""}`}>{value}</span>
    </div>
  );
}

function SectionHeader({
  step, eyebrow, title, description,
}: {
  step: number;
  eyebrow: string;
  title: string;
  description?: string;
}) {
  return (
    <div className="flex items-start gap-4">
      <div className="flex-shrink-0 mt-1">
        <div className="w-10 h-10 rounded-full ax-gradient-brand text-white inline-flex items-center justify-center ax-display text-base font-semibold shadow-[var(--shadow-brand)]">
          {step}
        </div>
      </div>
      <div className="flex-1 min-w-0">
        <p className="ax-eyebrow">{eyebrow}</p>
        <h2 className="ax-heading text-[26px] mt-1.5 leading-tight">{title}</h2>
        {description && (
          <p className="text-sm text-[var(--foreground-soft)] mt-2 leading-relaxed max-w-2xl">{description}</p>
        )}
      </div>
    </div>
  );
}
