import { NextRequest, NextResponse } from "next/server";
import { ensureTable, getAgreementHistory } from "@/lib/aca/db";
import { requireAcaStaff } from "@/lib/aca/sign-auth";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAcaStaff();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id } = await params;
  const numId = parseInt(id, 10);
  if (isNaN(numId)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  try {
    await ensureTable();
    const items = await getAgreementHistory(numId);
    return NextResponse.json({ items });
  } catch (err) {
    console.error("[history] Error for id=", numId, err);
    return NextResponse.json({ error: "Failed to load history" }, { status: 500 });
  }
}
