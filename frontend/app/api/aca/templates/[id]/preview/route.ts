import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/aca/staffAuth";
import { getTemplate, getTemplateDocx } from "@/lib/aca/db";
import { fillTemplateBytes } from "@/lib/aca/fillTemplateBytes";

// Renders the template's DOCX with admin-supplied sample values + the same
// auto-injected system keys (ssaNumber, agreementDate, address) the live
// sign flow uses. Returned as base64 so the existing DocxPreview component
// can render it in-browser without an extra round-trip.

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { id } = await params;
  const numId = parseInt(id, 10);
  if (isNaN(numId)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  let body: { values?: Record<string, unknown> };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const tpl = await getTemplate(numId);
  if (!tpl) return NextResponse.json({ error: "Template not found" }, { status: 404 });

  const docx = await getTemplateDocx(numId);
  if (!docx) return NextResponse.json({ error: "Template DOCX missing" }, { status: 404 });

  // Coerce values to strings; preserve any keys the admin passed (they may
  // have added extra placeholders in the DOCX that aren't in tpl.fields yet).
  const cleanedValues: Record<string, string> = {};
  for (const [k, v] of Object.entries(body.values ?? {})) {
    cleanedValues[k] = v == null ? "" : String(v);
  }

  // Auto-injected system keys, matching the live sign flow in
  // app/sign/[id]/page.tsx. PREVIEW-XXXX as the SSA so the rendered doc is
  // visibly a sample rather than a real agreement number.
  const today = new Date();
  const agreementDate = `${String(today.getUTCMonth() + 1).padStart(2, "0")}/${String(today.getUTCDate()).padStart(2, "0")}/${today.getUTCFullYear()}`;
  const address = [
    cleanedValues.addressLine1,
    cleanedValues.addressLine2,
    [cleanedValues.city, cleanedValues.addressState, cleanedValues.zip].filter(Boolean).join(", "),
  ].filter(Boolean).join(", ");

  let docxBuffer: Buffer;
  try {
    const bytes = fillTemplateBytes({
      docxBytes: docx.data,
      values: {
        ...cleanedValues,
        ssaNumber: cleanedValues.ssaNumber || "PREVIEW-0000",
        agreementDate: cleanedValues.agreementDate || agreementDate,
        address: cleanedValues.address || address,
      },
    });
    docxBuffer = Buffer.from(bytes);
  } catch (err) {
    console.error("[templates:preview] fillTemplateBytes error for id=", numId, err);
    return NextResponse.json(
      { error: `Could not render preview: ${(err as Error).message}` },
      { status: 500 }
    );
  }

  return NextResponse.json({
    docxBase64: docxBuffer.toString("base64"),
    templateName: tpl.name,
  });
}
