import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/aca/staffAuth";
import {
  getTemplate, updateTemplate, deleteTemplate, countTemplateReferences,
} from "@/lib/aca/db";
import { validateTemplateFields } from "@/lib/aca/validateTemplateFields";

const DOCX_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const MAX_DOCX_BYTES = 10 * 1024 * 1024;

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { id } = await params;
  const numId = parseInt(id, 10);
  if (isNaN(numId)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const tpl = await getTemplate(numId);
  if (!tpl) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ template: tpl });
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { id } = await params;
  const numId = parseInt(id, 10);
  if (isNaN(numId)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart/form-data" }, { status: 400 });
  }

  const name = String(formData.get("name") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim() || null;
  const fieldsRaw = String(formData.get("fields") ?? "[]");
  const file = formData.get("file");

  // Optimistic-lock token: the editor sends back the updated_at it loaded. If
  // absent we fall through to a plain update (back-compat), but the client
  // sends it so concurrent edits surface as a 409 rather than a silent clobber.
  const expectedRaw = formData.get("expectedUpdatedAt");
  let expectedUpdatedAt: Date | undefined;
  if (typeof expectedRaw === "string" && expectedRaw) {
    const parsed = new Date(expectedRaw);
    if (isNaN(parsed.getTime())) {
      return NextResponse.json({ error: "Invalid expectedUpdatedAt" }, { status: 400 });
    }
    expectedUpdatedAt = parsed;
  }

  if (!name || name.length > 200) {
    return NextResponse.json({ error: "name is required (max 200 chars)" }, { status: 400 });
  }
  let fieldsParsed: unknown;
  try { fieldsParsed = JSON.parse(fieldsRaw); }
  catch { return NextResponse.json({ error: "fields must be valid JSON" }, { status: 400 }); }
  const v = validateTemplateFields(fieldsParsed);
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 });

  let docxData: Buffer | undefined;
  let docxFilename: string | undefined;
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_DOCX_BYTES) {
      return NextResponse.json({ error: "file size exceeds 10 MB" }, { status: 400 });
    }
    docxData = Buffer.from(await file.arrayBuffer());
    if (docxData.length < 4 || !docxData.subarray(0, 4).equals(DOCX_MAGIC)) {
      return NextResponse.json({ error: "file is not a valid DOCX" }, { status: 400 });
    }
    docxFilename = file.name || "template.docx";
  }

  const result = await updateTemplate(numId, {
    name,
    description,
    docxData,
    docxFilename,
    fields: v.fields,
    updatedBy: auth.actor,
    expectedUpdatedAt,
  });
  if (result === "not_found") return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (result === "conflict") {
    return NextResponse.json(
      { error: "This template was changed by someone else since you opened it. Reload to see the latest version before saving again." },
      { status: 409 }
    );
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { id } = await params;
  const numId = parseInt(id, 10);
  if (isNaN(numId)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  // Refuse to delete a template that live invites or submissions still
  // reference — deleting it would orphan those rows and break sign-time
  // rendering + the audit trail.
  const refs = await countTemplateReferences(numId);
  if (refs > 0) {
    return NextResponse.json(
      { error: `Cannot delete: ${refs} invite${refs === 1 ? "" : "s"}/submission${refs === 1 ? "" : "s"} still reference this template.` },
      { status: 409 }
    );
  }

  const ok = await deleteTemplate(numId);
  if (!ok) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
