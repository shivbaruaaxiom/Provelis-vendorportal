import { NextRequest, NextResponse } from "next/server";
import { sendAcaEmail } from "@/lib/aca/email";
import {
  createAmendmentRequest, getSubmissionForSigning, ensureTable,
  validateSigningToken, markSubmissionAmendmentRequested, getTemplateDocx,
} from "@/lib/aca/db";
import { fillTemplate } from "@/lib/aca/fillTemplate";
import { fillTemplateBytes } from "@/lib/aca/fillTemplateBytes";

function escHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const NOTIFY_EMAIL = "shiv.barua@axiomglobal.com";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const numId = parseInt(id, 10);
  if (isNaN(numId)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  let body: { amendmentNotes?: string; signingToken?: string };
  try {
    body = await req.json() as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const notes = body.amendmentNotes?.trim() ?? "";
  if (!notes) return NextResponse.json({ error: "Amendment notes are required" }, { status: 400 });
  if (notes.length > 4000) return NextResponse.json({ error: "Notes too long (max 4000 chars)" }, { status: 400 });
  if (!body.signingToken || typeof body.signingToken !== "string" || body.signingToken.length > 128) {
    return NextResponse.json({ error: "Invalid signing token" }, { status: 400 });
  }

  try {
    await ensureTable();
    const sub = await getSubmissionForSigning(numId);
    if (!sub) return NextResponse.json({ error: "Not found" }, { status: 404 });

    // Verify the signing token is valid for this submission — format check above is
    // not sufficient. Without this, any caller who knows a sequential submission ID
    // can submit amendment requests for any agreement (leaking SSA number, company
    // name, signatory email via the notification email sent to Axiom).
    const tokenCheck = await validateSigningToken(numId, body.signingToken!);
    if (!tokenCheck.valid) {
      return NextResponse.json({ error: "Invalid or expired signing link" }, { status: 403 });
    }

    await createAmendmentRequest({
      submissionId: numId,
      signatoryEmail: sub.signatoryEmail,
      companyName: sub.companyName,
      ssaNumber: sub.ssaNumber,
      amendmentNotes: notes,
    });

    // Surface the amendment request in the staff dashboard immediately — without this
    // flip the row keeps showing "Awaiting Supplier" while the supplier has actually
    // refused to sign, hiding the action item from Axiom until the notification email
    // is read. Failure is logged but not fatal: the amendment_requests row and email
    // already constitute the system-of-record.
    await markSubmissionAmendmentRequested(numId).catch((statusErr) => {
      console.error(
        "[amendments] Failed to flip status to amendment_requested for submission id=", numId,
        "— amendment_requests row was created; dashboard status will be stale until manually corrected:",
        statusErr
      );
    });

    {
      const baseUrl = process.env.NEXT_PUBLIC_BASE_URL ?? "https://portal.axiomglobal.com";

      const address = [
        sub.addressLine1,
        sub.addressLine2?.trim() || null,
        `${sub.city}, ${sub.addressState} ${sub.zip}`,
      ].filter(Boolean).join(", ");

      const today = new Date().toLocaleDateString("en-US", { month: "2-digit", day: "2-digit", year: "numeric" });
      const yearOfIncorporation = sub.dateOfIncorporation?.split("/").pop() ?? new Date().getFullYear().toString();

      // Reconstruct the document the supplier was actually looking at when
      // they declined to sign. Same three-priority logic as app/sign/[id]/page.tsx:
      //   1. sub.amendmentDocx — if a prior revision has been uploaded by staff,
      //      use those exact bytes (the supplier is requesting a 2nd+ amendment)
      //   2. sub.templateId — if this submission was created from a custom
      //      template (Part B flow), fetch the stored template DOCX and fill
      //      it with the supplier's metadata
      //   3. Legacy — hard-coded SSA template filled from the well-known fields
      //
      // Before this fix, the route always took path 3 regardless of submission
      // type, so templated submissions emailed staff an empty SSA template
      // instead of the supplier's actual filled-in agreement.
      let docxAttachment: { name: string; contentType: string; bytes: Buffer } | undefined;
      try {
        let docxBuffer: Buffer;
        if (sub.amendmentDocx) {
          docxBuffer = sub.amendmentDocx;
        } else if (sub.templateId) {
          const templateDocx = await getTemplateDocx(sub.templateId);
          if (!templateDocx) {
            throw new Error(`Template ${sub.templateId} not found (likely deleted after invite was sent)`);
          }
          docxBuffer = Buffer.from(
            fillTemplateBytes({
              docxBytes: templateDocx.data,
              values: {
                ...sub.metadata,
                // Auto-injected values mirroring the sign-page render path so
                // {{ssaNumber}}, {{agreementDate}}, and {{address}} resolve
                // identically to what the supplier saw on-screen.
                ssaNumber: sub.ssaNumber,
                agreementDate: today,
                address,
              },
            })
          );
        } else {
          docxBuffer = fillTemplate({
            companyName: sub.companyName,
            stateOfIncorporation: sub.stateOfIncorporation,
            fein: sub.fein,
            dateOfIncorporation: sub.dateOfIncorporation,
            address,
            yearOfIncorporation,
            ssaNumber: sub.ssaNumber ?? "",
            signatoryName: sub.signatoryName,
            signatoryTitle: sub.signatoryTitle,
            agreementDate: today,
          });
        }
        const safeName = sub.companyName.replace(/[^a-zA-Z0-9]/g, "-").slice(0, 50);
        docxAttachment = {
          name: `AGT-SSA-${sub.ssaNumber}-${safeName}.docx`,
          contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          bytes: docxBuffer,
        };
      } catch (docErr) {
        console.error("[amendments] Failed to generate DOCX attachment:", docErr);
      }

      const amendEmail = await sendAcaEmail({
        to: NOTIFY_EMAIL,
        subject: `Amendment Request — AGT-SSA-${sub.ssaNumber} (${escHtml(sub.companyName)})`,
        html: `
          <div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:32px 24px">
            <img src="${baseUrl}/axiom-logo.png" alt="Axiom" style="height:36px;margin-bottom:24px" />
            <h2 style="font-size:18px;font-weight:700;color:#111;margin:0 0 8px">
              Amendment Request Received
            </h2>
            <p style="color:#444;font-size:14px;line-height:1.6;margin:0 0 20px">
              A supplier has declined to sign and submitted amendment notes for review.
            </p>
            <table style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:20px">
              <tr>
                <td style="padding:8px 0;color:#666;width:140px">Agreement</td>
                <td style="padding:8px 0;color:#111;font-weight:600">AGT-SSA-${escHtml(sub.ssaNumber ?? "")}</td>
              </tr>
              <tr>
                <td style="padding:8px 0;color:#666">Company</td>
                <td style="padding:8px 0;color:#111">${escHtml(sub.companyName)}</td>
              </tr>
              <tr>
                <td style="padding:8px 0;color:#666">Signatory</td>
                <td style="padding:8px 0;color:#111">${escHtml(sub.signatoryName)} &lt;${escHtml(sub.signatoryEmail)}&gt;</td>
              </tr>
            </table>
            <div style="background:#f5f5f5;border-left:4px solid #5C3D99;padding:16px;border-radius:4px;margin-bottom:24px">
              <p style="font-size:12px;font-weight:600;color:#666;text-transform:uppercase;letter-spacing:.05em;margin:0 0 8px">
                Requested Amendments
              </p>
              <p style="font-size:14px;color:#111;line-height:1.6;margin:0;white-space:pre-wrap">${escHtml(notes)}</p>
            </div>
            <p style="color:#888;font-size:12px">
              Review this request and follow up directly with the supplier at
              <a href="mailto:${escHtml(sub.signatoryEmail)}" style="color:#5C3D99">${escHtml(sub.signatoryEmail)}</a>.
            </p>
          </div>
        `,
        attachment: docxAttachment,
      });
      if (!amendEmail.ok) {
        console.error("[amendments] notification email failed:", amendEmail.error);
      }
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[amendments] Error:", err);
    return NextResponse.json({ error: "Failed to submit — please try again." }, { status: 500 });
  }
}
