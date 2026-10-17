import { NextRequest, NextResponse } from "next/server";
import { getAgreementRevision } from "@/lib/aca/db";
import { requireAcaStaff } from "@/lib/aca/sign-auth";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; version: string }> }
) {
  const auth = await requireAcaStaff();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id, version } = await params;
  const numId = parseInt(id, 10);
  const numVersion = parseInt(version, 10);
  if (isNaN(numId) || isNaN(numVersion)) {
    return NextResponse.json({ error: "Invalid id or version" }, { status: 400 });
  }

  try {
    const rev = await getAgreementRevision(numId, numVersion);
    if (!rev) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return new NextResponse(rev.docxData as unknown as BodyInit, {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="${rev.filename}"`,
      },
    });
  } catch (err) {
    console.error("[revision] Error for id=", numId, "version=", numVersion, err);
    return NextResponse.json({ error: "Failed to load revision" }, { status: 500 });
  }
}
