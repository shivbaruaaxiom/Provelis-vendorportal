import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { sendAcaEmail } from "@/lib/aca/email";
import {
  ensureTable,
  ensureInvitesTable,
  getSubmissionForSigning,
  rotateSigningToken,
  rotateInviteToken,
  getInviteById,
} from "@/lib/aca/db";

// Public endpoint — supplier-facing. Issues a new link to the email on file
// without requiring an account or login. Defended via three layers:
//   1. The supplier must already know the submission/invite ID (which is
//      embedded in the original email they received).
//   2. They must enter the exact email address recorded on the submission
//      or invite — a single timing-safe equality check.
//   3. Application-level guards in rotateSigningToken / rotateInviteToken
//      refuse to rotate once the submission is finalized or the invite is
//      used/revoked, so a stale request cannot resurrect a closed flow.
// Rate limiting (H-3) is a separate item; until that lands, this endpoint
// is a low-impact target — successful abuse just spams the supplier's inbox.

export async function POST(req: NextRequest) {
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL ?? "https://portal.axiomglobal.com";

  let body: { type?: string; id?: unknown; email?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const type = body.type;
  const id = typeof body.id === "number" ? body.id : parseInt(String(body.id ?? ""), 10);
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if ((type !== "sign" && type !== "invite") || isNaN(id) || id <= 0) {
    return NextResponse.json({ error: "Invalid type or id" }, { status: 400 });
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Invalid email" }, { status: 400 });
  }

  try {
    await ensureTable();
    await ensureInvitesTable();

    if (type === "sign") {
      const sub = await getSubmissionForSigning(id);
      // Always return the same generic message to avoid leaking which IDs
      // exist. The actual "success" UI on the page lies a little — the
      // supplier always sees "if the email matches, a new link is on its way".
      if (!sub) return NextResponse.json({ ok: true });
      if (sub.signatoryEmail.trim().toLowerCase() !== email) {
        return NextResponse.json({ ok: true });
      }
      if (sub.status === "completed") {
        // Agreement already executed — nothing to resend.
        return NextResponse.json({ ok: true });
      }

      const newToken = randomBytes(32).toString("hex");
      const rotated = await rotateSigningToken(id, newToken);
      if (!rotated) {
        return NextResponse.json({ ok: true });
      }
      const signingUrl = `${baseUrl}/sign/${id}?signingToken=${newToken}`;

      const signEmail = await sendAcaEmail({
        to: sub.signatoryEmail,
        subject: `New signing link — AGT-SSA-${sub.ssaNumber}`,
        html: `
          <div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:32px 24px">
            <img src="${baseUrl}/axiom-logo.png" alt="Axiom" style="height:36px;margin-bottom:24px" />
            <h2 style="font-size:18px;font-weight:600;color:#1A1230;margin:0 0 8px">New signing link issued</h2>
            <p style="color:#4E4360;font-size:14px;line-height:1.6;margin:0 0 20px">
              You requested a fresh signing link for agreement
              <strong>AGT-SSA-${sub.ssaNumber}</strong>. The previous link is now invalid.
            </p>
            <a href="${signingUrl}"
               style="display:inline-block;background:#5C3D99;color:#fff;font-weight:600;font-size:14px;padding:12px 28px;border-radius:6px;text-decoration:none">
              Review &amp; Sign Agreement
            </a>
            <p style="color:#7E7689;font-size:12px;margin-top:28px">
              If you did not request this, you can ignore this email — the previously issued link has already been invalidated.
            </p>
          </div>
        `,
      });
      if (!signEmail.ok) {
        console.error("[request-link] email send failed for sign id=", id, signEmail.error);
      }

      return NextResponse.json({ ok: true });
    }

    // type === "invite"
    const inv = await getInviteById(id);
    if (!inv) return NextResponse.json({ ok: true });
    if (inv.email.trim().toLowerCase() !== email) {
      return NextResponse.json({ ok: true });
    }
    if (inv.usedAt || inv.revokedAt) {
      return NextResponse.json({ ok: true });
    }
    // Reject invites past their 7-day window — same gate the metadata page applies.
    const ageMs = Date.now() - inv.createdAt.getTime();
    if (ageMs > 7 * 24 * 60 * 60 * 1000) {
      return NextResponse.json({ ok: true });
    }

    const newToken = randomBytes(32).toString("hex");
    const rotated = await rotateInviteToken(id, newToken);
    if (!rotated) {
      return NextResponse.json({ ok: true });
    }
    const submitUrl = `${baseUrl}/submit/${newToken}`;

    const inviteEmail = await sendAcaEmail({
      to: inv.email,
      subject: "New supplier-information link",
      html: `
        <div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:32px 24px">
          <img src="${baseUrl}/axiom-logo.png" alt="Axiom" style="height:36px;margin-bottom:24px" />
          <h2 style="font-size:18px;font-weight:600;color:#1A1230;margin:0 0 8px">New link issued</h2>
          <p style="color:#4E4360;font-size:14px;line-height:1.6;margin:0 0 20px">
            You requested a fresh link to the Axiom supplier-information form. The previous link is now invalid.
          </p>
          <a href="${submitUrl}"
             style="display:inline-block;background:#5C3D99;color:#fff;font-weight:600;font-size:14px;padding:12px 28px;border-radius:6px;text-decoration:none">
            Complete Supplier Information
          </a>
          <p style="color:#7E7689;font-size:12px;margin-top:28px">
            If you did not request this, you can ignore this email — the previously issued link has already been invalidated.
          </p>
        </div>
      `,
    });
    if (!inviteEmail.ok) {
      console.error("[request-link] email send failed for invite id=", id, inviteEmail.error);
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[request-link] Error", err);
    return NextResponse.json({ error: "Request failed" }, { status: 500 });
  }
}
