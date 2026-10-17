import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { sendAcaEmail } from "@/lib/aca/email";
import {
  ensureTable, getSubmissionForSigning, storeAmendmentDocx, insertAgreementRevision,
} from "@/lib/aca/db";
import { requireAcaStaff } from "@/lib/aca/sign-auth";

// DOCX magic bytes: PK\x03\x04 (ZIP local file header — all DOCX/Office Open XML files start here)
const DOCX_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // Staff-only — gated on the portal session (internal user); the revision row
  // records the acting internal user's email.
  const auth = await requireAcaStaff();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const staffEmail = auth.actor.email;

  const { id } = await params;
  const numId = parseInt(id, 10);
  if (isNaN(numId)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart/form-data" }, { status: 400 });
  }

  const file = formData.get("file");
  if (!file || typeof file === "string") {
    return NextResponse.json({ error: "file field is required" }, { status: 400 });
  }

  // 10 MB cap — typical SSA agreements are well under 1 MB; 10 MB gives generous headroom
  // for embedded images while blocking obviously wrong uploads.
  if (file.size > 10 * 1024 * 1024) {
    return NextResponse.json({ error: "File too large (max 10 MB)" }, { status: 400 });
  }

  const bytes = Buffer.from(await file.arrayBuffer());

  // Magic-byte check — rejects non-ZIP (therefore non-DOCX) files regardless of the
  // Content-Type header, which is browser-controlled and cannot be trusted.
  if (bytes.length < 4 || !bytes.subarray(0, 4).equals(DOCX_MAGIC)) {
    return NextResponse.json({ error: "File does not appear to be a valid DOCX" }, { status: 400 });
  }

  try {
    await ensureTable();
    const sub = await getSubmissionForSigning(numId);
    if (!sub) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (sub.status !== "amendment_requested") {
      return NextResponse.json(
        { error: `Submission is not in amendment_requested status (current: ${sub.status})` },
        { status: 409 }
      );
    }

    // New signing token — invalidates any previously issued link
    const newToken = randomBytes(32).toString("hex");
    const safeName = sub.companyName.replace(/[^a-zA-Z0-9]/g, "-").slice(0, 50);
    const filename = `AGT-SSA-${sub.ssaNumber}-${safeName}-amended.docx`;

    await storeAmendmentDocx(numId, bytes, filename, newToken);

    // Preserve this revision in the history table — storeAmendmentDocx overwrites the
    // amendment_docx column on each upload, but agreement_revisions keeps every version
    // so the dashboard can show the full multi-round timeline.
    let revisionVersion: number | null = null;
    try {
      const rev = await insertAgreementRevision({
        agreementId: numId,
        docxData: bytes,
        filename,
        uploadedByEmail: staffEmail,
        amendmentRequestId: null,
      });
      revisionVersion = rev.versionNumber;
    } catch (revErr) {
      console.error("[amendment-upload] Failed to insert revision history row for id=", numId, revErr);
    }

    // Email supplier with the new signing link (best-effort, via portal MS Graph)
    {
      const baseUrl = process.env.NEXT_PUBLIC_BASE_URL ?? "https://portal.axiomglobal.com";
      const signingUrl = `${baseUrl}/sign/${numId}?signingToken=${newToken}`;

      const revEmail = await sendAcaEmail({
        to: sub.signatoryEmail,
        subject: `Revised Agreement Ready for Signature — AGT-SSA-${sub.ssaNumber}`,
        html: `
          <div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:32px 24px">
            <img src="${baseUrl}/axiom-logo.png" alt="Axiom" style="height:36px;margin-bottom:24px" />
            <h2 style="font-size:18px;font-weight:700;color:#111;margin:0 0 8px">
              Revised Agreement Ready for Your Review
            </h2>
            <p style="color:#444;font-size:14px;line-height:1.6;margin:0 0 20px">
              Dear ${sub.signatoryName},
            </p>
            <p style="color:#444;font-size:14px;line-height:1.6;margin:0 0 20px">
              Axiom has reviewed your amendment request for agreement
              <strong>AGT-SSA-${sub.ssaNumber}</strong> and uploaded a revised document
              for your review and signature.
            </p>
            <p style="color:#444;font-size:14px;line-height:1.6;margin:0 0 28px">
              Please click the button below to review the revised agreement and sign it.
            </p>
            <a href="${signingUrl}"
               style="display:inline-block;background:#5C3D99;color:#fff;font-weight:600;
                      font-size:14px;padding:12px 28px;border-radius:8px;text-decoration:none">
              Review &amp; Sign Revised Agreement
            </a>
            <p style="color:#888;font-size:12px;margin-top:28px">
              This signing link is unique to you. You can open it as many times as you need
              to review; it only becomes invalid once you complete the signature.
            </p>
            <p style="color:#888;font-size:12px;margin:8px 0 0">
              Lost this email?
              <a href="${baseUrl}/request-link?type=sign&amp;id=${numId}"
                 style="color:#5C3D99;text-decoration:underline">Request a new link</a>.
            </p>
            <p style="color:#aaa;font-size:11px;margin-top:16px">
              If you have questions, contact
              <a href="mailto:agreements@axiomglobal.com" style="color:#5C3D99">agreements@axiomglobal.com</a>.
            </p>
          </div>
        `,
      });
      if (!revEmail.ok) {
        console.error("[amendment-upload] supplier email failed for id=", numId, revEmail.error);
      }
    }

    return NextResponse.json({ ok: true, signingToken: newToken, versionNumber: revisionVersion });
  } catch (err) {
    console.error("[amendment-upload] Error for id=", numId, err);
    return NextResponse.json({ error: "Failed to store amendment — please try again." }, { status: 500 });
  }
}
