import { NextResponse } from "next/server";
import { listInvites } from "@/lib/aca/db";
import { requireAcaStaff } from "@/lib/aca/sign-auth";

export async function GET() {
  const auth = await requireAcaStaff();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const invites = await listInvites();
  // Trim the raw token before returning — staff doesn't need it client-side
  // and shipping the un-redacted token to every browser would re-expose what
  // C-2 fixed for signing tokens.
  return NextResponse.json({
    invites: invites.map((i) => ({
      id: i.id,
      email: i.email,
      createdAt: i.createdAt,
      usedAt: i.usedAt,
      revokedAt: i.revokedAt,
      createdByEmail: i.createdByEmail,
      revokedByEmail: i.revokedByEmail,
    })),
  });
}
