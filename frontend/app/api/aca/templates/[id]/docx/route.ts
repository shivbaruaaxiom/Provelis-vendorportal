import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/aca/staffAuth";
import { getTemplateDocx } from "@/lib/aca/db";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { id } = await params;
  const numId = parseInt(id, 10);
  if (isNaN(numId)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const docx = await getTemplateDocx(numId);
  if (!docx) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return new NextResponse(docx.data as unknown as BodyInit, {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="${docx.filename}"`,
    },
  });
}
