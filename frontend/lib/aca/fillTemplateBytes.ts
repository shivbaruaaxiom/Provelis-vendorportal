import PizZip from "pizzip";
import Docxtemplater from "docxtemplater";

// Placeholder substitution for admin-uploaded DOCX templates (Part B).
// Backed by docxtemplater so it correctly substitutes {{key}} even when Word
// has fragmented the placeholder across multiple <w:r> runs (typical after
// inline formatting changes, mid-placeholder backspace-and-retype, copy-paste
// of parts of the placeholder, etc.). The previous PizZip + regex
// implementation could only match single-run placeholders, which silently
// failed on plenty of real-world templates and confused operators who
// "typed it correctly in Word" but saw nothing get substituted.

export interface FillTemplateBytesParams {
  /** Accepts Buffer (server) or Uint8Array (browser) — PizZip handles both. */
  docxBytes: Buffer | Uint8Array;
  /** Map of {placeholder-key} → raw value. Keys correspond to
   *  agreement_templates.fields[*].key — same value the supplier entered.
   *  Missing keys are substituted with empty strings rather than left as
   *  literal {{tokens}} in the executed document. */
  values: Record<string, string | number | null | undefined>;
  /** Currently unused — drawn signatures land in the audit trail and the
   *  typed name covers the visible signature line. See improvements doc
   *  H-11 for the embed-PNG-in-DOCX plan. */
  supplierSignaturePng?: string;
}

/** Returns Uint8Array so this works in both Node and browser. Server callers
 *  that need a Buffer can wrap with `Buffer.from(result)`. The browser-side
 *  visual template editor uses it to drive a live preview as the operator
 *  types sample values. */
export function fillTemplateBytes(params: FillTemplateBytesParams): Uint8Array {
  const zip = new PizZip(params.docxBytes);
  if (!zip.file("word/document.xml")) {
    throw new Error("Uploaded DOCX is missing word/document.xml — file is not a valid Word document.");
  }

  const doc = new Docxtemplater(zip, {
    paragraphLoop: true,
    linebreaks: true,
    // Use {{ }} as delimiters so admins can leave existing braces in plain
    // text (currency, code samples, etc.) without escaping. This matches
    // the convention documented in the template builder UI.
    delimiters: { start: "{{", end: "}}" },
    // Missing values render as empty string rather than throwing or leaving
    // literal placeholders behind. Empty-string is the correct legal-doc
    // outcome — a visible "{{x}}" in an executed agreement is far worse than
    // a blank.
    nullGetter: () => "",
  });

  // Coerce every value to a plain string up front. docxtemplater accepts
  // strings/numbers/nulls but is happiest with consistent types.
  const cleanValues: Record<string, string> = {};
  for (const [k, v] of Object.entries(params.values)) {
    cleanValues[k] = v == null ? "" : String(v);
  }

  doc.render(cleanValues);

  return doc.getZip().generate({ type: "uint8array" }) as Uint8Array;
}
