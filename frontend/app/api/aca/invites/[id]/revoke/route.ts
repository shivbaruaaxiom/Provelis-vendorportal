import { NextRequest, NextResponse } from "next/server";
import { revokeInvite } from "@/lib/aca/db";
import { requireAcaStaff } from "@/lib/aca/sign-auth";

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAcaStaff();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const actor = auth.actor.email;

  const { id } = await params;
  const numId = parseInt(id, 10);
  if (isNaN(numId)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const ok = await revokeInvite(numId, actor);
  if (!ok) {
    return NextResponse.json(
      { error: "Invite is not revocable (already used, already revoked, or does not exist)" },
      { status: 409 }
    );
  }
  return NextResponse.json({ ok: true });
}
