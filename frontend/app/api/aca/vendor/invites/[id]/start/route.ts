import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { ensureInvitesTable, getInviteById, rotateInviteToken } from "@/lib/aca/db";
import { requireAcaVendor } from "@/lib/aca/sign-auth";

/**
 * In-portal "start signing" for a logged-in vendor. The vendor owns the invite
 * (invite.vendor_id === session.vendorId), so instead of an emailed link we mint
 * a fresh one-time token on demand and hand back the /submit/{token} URL. This
 * reuses the entire existing token engine (submit → sign) unchanged; the token
 * is only ever issued to the authenticated owning vendor.
 */
export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAcaVendor();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id } = await params;
  const numId = Number(id);
  if (!Number.isInteger(numId) || numId <= 0) {
    return NextResponse.json({ error: "Invalid invite id" }, { status: 400 });
  }

  await ensureInvitesTable();
  const invite = await getInviteById(numId);
  if (!invite) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  // Ownership: the invite must belong to the caller's vendor. Anything else is
  // treated as not-found so we don't leak the existence of other vendors' invites.
  if (!invite.vendorId || invite.vendorId !== auth.actor.vendorId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (invite.revokedAt) {
    return NextResponse.json({ error: "This request was withdrawn." }, { status: 409 });
  }
  if (invite.usedAt) {
    return NextResponse.json({ error: "This request has already been completed." }, { status: 409 });
  }

  const token = randomBytes(32).toString("hex");
  const rotated = await rotateInviteToken(numId, token);
  if (!rotated) {
    // Lost a race (revoked/used between the read and the rotate).
    return NextResponse.json({ error: "This request is no longer available." }, { status: 409 });
  }

  return NextResponse.json({ submitUrl: `/submit/${token}` });
}
