import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/aca/staffAuth";
import {
  getTemplate, getTemplateDocx, updateTemplate, SYSTEM_SIGNATORY_EMAIL_KEY,
  type TemplateField, type TemplateFieldType,
} from "@/lib/aca/db";
import { injectPlaceholder } from "@/lib/aca/injectPlaceholder";
import { RESERVED_KEYS } from "@/lib/aca/extractDocxKeys";

const VALID_TYPES: Set<TemplateFieldType> = new Set([
  "text", "email", "date", "select", "textarea", "number", "checkbox",
]);

// Called from the visual template editor when the operator selects text in
// the rendered DOCX preview and clicks "Mark as field". Updates the stored
// DOCX bytes to replace the selected text with `{{key}}` AND appends the
// matching field row to the template — atomic enough that an operator
// never ends up with a placeholder in the DOCX without a corresponding
// field, or vice versa.
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { id } = await params;
  const numId = parseInt(id, 10);
  if (isNaN(numId)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  let body: { selectedText?: unknown; key?: unknown; label?: unknown; type?: unknown; required?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const selectedText = typeof body.selectedText === "string" ? body.selectedText : "";
  const key = typeof body.key === "string" ? body.key.trim() : "";
  const label = typeof body.label === "string" ? body.label.trim() : "";
  const type: TemplateFieldType = (typeof body.type === "string" && VALID_TYPES.has(body.type as TemplateFieldType))
    ? (body.type as TemplateFieldType)
    : "text";
  const required = Boolean(body.required);

  if (!selectedText.trim()) {
    return NextResponse.json({ error: "selectedText is required" }, { status: 400 });
  }
  if (!/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(key)) {
    return NextResponse.json({ error: "Invalid field key" }, { status: 400 });
  }
  // Reserved keys (ssaNumber, agreementDate, address) are auto-injected by the
  // sign flow. Letting an operator bind one to a supplier field would have the
  // system silently overwrite the supplier's value at sign time.
  if (RESERVED_KEYS.has(key)) {
    return NextResponse.json(
      { error: `"${key}" is a reserved system field and is filled in automatically — pick a different key.` },
      { status: 400 }
    );
  }
  if (!label || label.length > 200) {
    return NextResponse.json({ error: "Label is required (max 200 chars)" }, { status: 400 });
  }

  const tpl = await getTemplate(numId);
  if (!tpl) return NextResponse.json({ error: "Template not found" }, { status: 404 });

  // Refuse if the operator is reusing a key that already exists — except for
  // the signatoryEmail row, which is intentionally seeded by default and
  // can receive a placeholder later.
  const existing = tpl.fields.find((f) => f.key === key);
  if (existing && key !== SYSTEM_SIGNATORY_EMAIL_KEY) {
    return NextResponse.json({ error: `Field key "${key}" already exists in this template` }, { status: 400 });
  }

  const docx = await getTemplateDocx(numId);
  if (!docx) return NextResponse.json({ error: "Template DOCX missing" }, { status: 404 });

  // replaceAll: every occurrence of the selected text becomes the placeholder.
  // Without this, a string that repeats in the template (company name, etc.)
  // would leave all-but-the-first instance hardcoded with no warning.
  const result = injectPlaceholder(docx.data, selectedText, key, { replaceAll: true });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });

  // Build the next field list. If the key matches the system signatoryEmail
  // row, update its existing entry (preserve required+type invariants) rather
  // than appending a duplicate.
  let newFields: TemplateField[];
  if (existing) {
    newFields = tpl.fields.map((f) =>
      f.key === key
        ? { ...f, label, /* keep type/required as system invariants for sig */
            ...(key === SYSTEM_SIGNATORY_EMAIL_KEY
              ? { type: "email" as const, required: true }
              : { type, required }) }
        : f
    );
  } else {
    newFields = [...tpl.fields, { key, label, type, required }];
  }

  const updated = await updateTemplate(numId, {
    name: tpl.name,
    description: tpl.description,
    docxData: Buffer.from(result.newBytes),
    docxFilename: tpl.docxFilename,
    fields: newFields,
    updatedBy: auth.actor,
    // Guard against a concurrent edit landing between our read of tpl and this
    // write — without it, two overlapping injections could clobber each other.
    expectedUpdatedAt: tpl.updatedAt,
  });
  if (updated === "not_found") return NextResponse.json({ error: "Template not found" }, { status: 404 });
  if (updated === "conflict") {
    return NextResponse.json(
      { error: "This template changed while you were editing it. Reload the editor and mark the field again." },
      { status: 409 }
    );
  }

  return NextResponse.json({ ok: true, strategy: result.strategy, replacements: result.replacements });
}
