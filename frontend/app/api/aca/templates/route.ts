import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, resolveActorEmail } from "@/lib/aca/staffAuth";
import { listTemplates, createTemplate } from "@/lib/aca/db";
import { validateTemplateFields } from "@/lib/aca/validateTemplateFields";

// DOCX magic bytes: PK\x03\x04 (ZIP local file header)
const DOCX_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const MAX_DOCX_BYTES = 10 * 1024 * 1024; // 10 MB

export async function GET() {
  // GET is allowlist-gated (not admin-gated) so non-admin staff can populate
  // the template dropdown in the Invite supplier modal. Mutations stay admin-
  // only via requireAdmin in POST / PUT / DELETE.
  const actor = await resolveActorEmail();
  if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const templates = await listTemplates();
  return NextResponse.json({ templates });
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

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

  if (!name || name.length > 200) {
    return NextResponse.json({ error: "name is required (max 200 chars)" }, { status: 400 });
  }
  let fieldsParsed: unknown;
  try {
    fieldsParsed = JSON.parse(fieldsRaw);
  } catch {
    return NextResponse.json({ error: "fields must be valid JSON" }, { status: 400 });
  }
  const v = validateTemplateFields(fieldsParsed);
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 });

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "file is required (DOCX upload)" }, { status: 400 });
  }
  if (file.size === 0 || file.size > MAX_DOCX_BYTES) {
    return NextResponse.json({ error: "file size must be 1 byte to 10 MB" }, { status: 400 });
  }
  const buf = Buffer.from(await file.arrayBuffer());
  if (buf.length < 4 || !buf.subarray(0, 4).equals(DOCX_MAGIC)) {
    return NextResponse.json({ error: "file does not look like a DOCX (missing ZIP magic bytes)" }, { status: 400 });
  }

  const id = await createTemplate({
    name,
    description,
    docxData: buf,
    docxFilename: file.name || "template.docx",
    fields: v.fields,
    createdBy: auth.actor,
  });

  return NextResponse.json({ ok: true, id });
}
