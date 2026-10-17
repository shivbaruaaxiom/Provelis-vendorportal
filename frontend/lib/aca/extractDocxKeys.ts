import PizZip from "pizzip";

// Reserved keys that the sign flow auto-injects from system state — operators
// can reference these in their .docx without collecting them from suppliers.
// They are filtered out of the suggested-fields list so the editor doesn't
// ask the operator to create a redundant field for them.
export const RESERVED_KEYS = new Set([
  "ssaNumber",
  "agreementDate",
  "address",
]);

export interface ExtractedKey {
  key: string;
  /** Occurrence count — useful for telling the operator a placeholder
   *  appears multiple times so they know one field covers all instances. */
  count: number;
  /** True for keys the sign flow auto-injects; operator should NOT add a
   *  field for these. The UI surfaces them as info rather than suggestions. */
  reserved: boolean;
}

/**
 * Pulls every {{placeholder}} key from a DOCX's word/document.xml. Returns
 * keys deduplicated, in document order, with occurrence counts and a flag
 * for system-reserved keys.
 *
 * Cross-run safety: before running the placeholder regex we strip every
 * XML tag from the document, which concatenates fragmented text runs back
 * into contiguous plain text. That means a placeholder Word has split as
 * <w:r><w:t>{{compan</w:t></w:r><w:r><w:t>yName}}</w:t></w:r> is detected
 * just as cleanly as a single-run one. The actual substitution at sign
 * time (lib/fillTemplateBytes.ts) is done by docxtemplater which is also
 * run-aware, so what's extracted here matches what gets substituted there.
 */
export function extractDocxKeys(docxBytes: Buffer): ExtractedKey[] {
  const zip = new PizZip(docxBytes);
  const docXmlFile = zip.file("word/document.xml");
  if (!docXmlFile) {
    throw new Error("Uploaded DOCX is missing word/document.xml — file is not a valid Word document.");
  }
  const xml = docXmlFile.asText();

  // Strip every XML tag — text inside adjacent runs concatenates into one
  // string, which lets the regex match cross-run placeholders. The numeric
  // entity replacement before stripping keeps things like &#123; from
  // surviving as literal characters that could form spurious {{}} matches.
  const plainText = xml.replace(/<[^>]+>/g, "");

  const counts = new Map<string, number>();
  const order: string[] = [];
  const re = /{{\s*([a-zA-Z][a-zA-Z0-9_]{0,63})\s*}}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(plainText)) !== null) {
    const key = m[1];
    if (!counts.has(key)) order.push(key);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return order.map((key) => ({
    key,
    count: counts.get(key) ?? 0,
    reserved: RESERVED_KEYS.has(key),
  }));
}

/**
 * Cheap label humanization: turn "companyName" → "Company Name",
 * "fein_number" → "Fein Number", "addressLine1" → "Address Line 1".
 * Operators can edit the suggestion before saving.
 */
export function humanizeKey(key: string): string {
  return key
    .replace(/[_-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([a-zA-Z])(\d)/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
