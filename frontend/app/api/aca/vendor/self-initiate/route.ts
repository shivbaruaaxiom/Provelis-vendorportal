import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { createInvite, ensureTable } from "@/lib/aca/db";
import { requireAcaVendor } from "@/lib/aca/sign-auth";

/**
 * Vendor-initiated signing (the second direction of the bidirectional flow):
 * a logged-in vendor chooses to sign an SSA without waiting for a staff invite.
 * We self-create an invite stamped with the vendor's own id + email, mint a
 * one-time token, and hand back the /submit/{token} URL — reusing the exact same
 * token engine (submit → sign) as the staff-initiated path. vendor_id propagates
 * to the submission, so it lands in the vendor's own /vendor/agreements list.
 */
export async function POST() {
  const auth = await requireAcaVendor();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  await ensureTable();
  const token = randomBytes(32).toString("hex");
  // createdByEmail = the vendor (they initiated it); legacy SSA (templateId null).
  await createInvite(auth.actor.email, token, auth.actor.email, null, auth.actor.vendorId);

  return NextResponse.json({ submitUrl: `/submit/${token}` });
}
