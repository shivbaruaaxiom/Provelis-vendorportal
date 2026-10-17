import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/aca/staffAuth";
import { extractDocxKeys, humanizeKey } from "@/lib/aca/extractDocxKeys";

// DOCX magic bytes — same check the template create/update routes use.
const DOCX_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const MAX_DOCX_BYTES = 10 * 1024 * 1024;

// Called by the template editor when the operator picks a .docx. Parses the
// document, returns every {{placeholder}} key it finds, and pre-builds field
// suggestions with humanized labels. The editor populates its field list
// from this response so the operator never has to re-type the keys.
export async function POST(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart/form-data" }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "file is required" }, { status: 400 });
  }
  if (file.size === 0 || file.size > MAX_DOCX_BYTES) {
    return NextResponse.json({ error: "file size must be 1 byte to 10 MB" }, { status: 400 });
  }
  const buf = Buffer.from(await file.arrayBuffer());
  if (buf.length < 4 || !buf.subarray(0, 4).equals(DOCX_MAGIC)) {
    return NextResponse.json({ error: "file is not a valid DOCX" }, { status: 400 });
  }

  let keys: ReturnType<typeof extractDocxKeys>;
  try {
    keys = extractDocxKeys(buf);
  } catch (err) {
    // Log the raw library error (PizZip/docxtemplater internals) server-side
    // only — returning it to the client leaks file paths and library versions.
    console.error("[templates:extract-keys] Failed to parse DOCX:", err);
    return NextResponse.json(
      { error: "Could not read this file as a Word document. Make sure it's a valid .docx." },
      { status: 400 }
    );
  }

  // Split into operator-editable suggestions and reserved (system-injected)
  // keys so the client can render them differently — reserved keys get a
  // "no action needed" info row instead of a field row.
  const suggestions = keys
    .filter((k) => !k.reserved)
    .map((k) => ({
      key: k.key,
      label: humanizeKey(k.key),
      type: "text" as const,
      required: true,
      count: k.count,
    }));
  const reserved = keys.filter((k) => k.reserved).map((k) => ({ key: k.key, count: k.count }));

  return NextResponse.json({ suggestions, reserved });
}
