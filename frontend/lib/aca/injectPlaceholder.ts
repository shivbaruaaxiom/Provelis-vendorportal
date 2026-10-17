import PizZip from "pizzip";

// Surgery for the visual template editor: takes the DOCX bytes, a string
// the operator highlighted in the rendered preview, and a key, and rewrites
// the DOCX to replace that text with {{key}} so future substitution at sign
// time can fill it in. Returns plain Uint8Array bytes so the same function
// works in Node (server-side inject endpoint) and in the browser (the
// template editor does field injection entirely client-side, only uploading
// the final modified DOCX on save).
//
// Two find strategies, tried in order:
//   1. Literal find-and-replace in word/document.xml. Works whenever the
//      selected text exists contiguously inside a single <w:t> run, which
//      is the overwhelming common case for text Word didn't fragment.
//   2. Tag-stripped find: strip every XML tag, find the offset of the
//      selected text in the resulting plain text, then walk the original
//      XML to find the corresponding <w:t> boundaries and rewrite them.
//      Handles cross-run selections — selections that begin in one <w:r>
//      and end in another.
//
// `replaceAll: true` runs both strategies in a loop until no more matches
// are found anywhere. This is what the visual editor uses by default: if
// "Wayne Enterprises" appears five times in an example contract, all five
// become the same placeholder so the operator only has to highlight once.

export interface InjectOptions {
  /** When true, replace every occurrence of the selected text, not just the
   *  first. Defaults to false to preserve the legacy server-side endpoint's
   *  one-occurrence-at-a-time semantics. */
  replaceAll?: boolean;
}

export interface InjectResult {
  ok: true;
  /** Uint8Array works in both Node (Buffer extends Uint8Array) and the
   *  browser; lets the same implementation back the server route and the
   *  client-side visual editor. */
  newBytes: Uint8Array;
  /** Strategy used for the last successful rewrite — useful for the client
   *  to surface gentle feedback. */
  strategy: "literal" | "cross_run";
  /** Number of occurrences actually rewritten. Always >= 1 when ok=true. */
  replacements: number;
}
export interface InjectFailure {
  ok: false;
  error: string;
}

// Sanity guard for the cross-run rewrite path: every <w:t ...> opening tag
// must still have a matching </w:t>. The string-surgery in strategy 2 slices
// document.xml at computed offsets; if an offset ever lands mid-tag (a bug in
// the offset math, or an unusual run structure) the result would be a DOCX
// Word refuses to open. Cheap to verify, and far better to fail the inject
// than to persist a corrupt template.
function wtTagsBalanced(xml: string): boolean {
  const open = (xml.match(/<w:t\b[^>]*>/g) ?? []).length;
  const close = (xml.match(/<\/w:t>/g) ?? []).length;
  return open === close;
}

function escXml(s: string): string {
  return s
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// Single-pass replacement. Tries strategy 1 first (cheap, contiguous-run
// case), then falls back to strategy 2 (cross-run). Returns the new XML
// and the strategy used, or null if the selected text could not be found
// in either form.
function injectOnceInXml(
  xml: string,
  selectedText: string,
  placeholder: string
): { newXml: string; strategy: "literal" | "cross_run" } | null {
  // ── Strategy 1: literal XML-escaped find-and-replace ──────────────────
  const xmlEscaped = escXml(selectedText);
  const idx = xml.indexOf(xmlEscaped);
  if (idx !== -1) {
    return {
      newXml: xml.substring(0, idx) + placeholder + xml.substring(idx + xmlEscaped.length),
      strategy: "literal",
    };
  }

  // ── Strategy 2: cross-run fallback ────────────────────────────────────
  // Build a list of every <w:t>...</w:t> text segment along with the XML
  // index where its content starts and ends. Concatenating those gives the
  // plain text; finding the selection in that string tells us which text
  // segments to rewrite.
  interface Segment {
    contentStart: number;
    contentEnd: number;
    text: string;
  }
  const segments: Segment[] = [];
  const tRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g;
  let tm: RegExpExecArray | null;
  while ((tm = tRe.exec(xml)) !== null) {
    const openTagEnd = tm.index + tm[0].indexOf(">") + 1;
    const contentStart = openTagEnd;
    const contentEnd = openTagEnd + tm[1].length;
    segments.push({ contentStart, contentEnd, text: tm[1] });
  }

  let plain = "";
  const segmentStart: number[] = [];
  for (const s of segments) {
    segmentStart.push(plain.length);
    plain += s.text;
  }

  const decoded = plain
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

  const matchAt = decoded.indexOf(selectedText);
  if (matchAt === -1) return null;

  function decodedOffsetToPlain(decodedOffset: number): number {
    let plainPos = 0;
    let decPos = 0;
    while (decPos < decodedOffset && plainPos < plain.length) {
      if (plain[plainPos] === "&") {
        const semi = plain.indexOf(";", plainPos);
        if (semi !== -1 && semi - plainPos < 10) {
          plainPos = semi + 1;
          decPos += 1;
          continue;
        }
      }
      plainPos += 1;
      decPos += 1;
    }
    return plainPos;
  }
  const plainStart = decodedOffsetToPlain(matchAt);
  const plainEnd = decodedOffsetToPlain(matchAt + selectedText.length);

  function segmentAt(plainPos: number): { i: number; offsetInSegment: number } {
    for (let i = 0; i < segments.length; i++) {
      const segStart = segmentStart[i];
      const segEnd = segStart + segments[i].text.length;
      if (plainPos >= segStart && plainPos <= segEnd) {
        return { i, offsetInSegment: plainPos - segStart };
      }
    }
    return { i: segments.length - 1, offsetInSegment: segments[segments.length - 1].text.length };
  }
  const startLoc = segmentAt(plainStart);
  const endLoc = segmentAt(plainEnd);
  const startSeg = segments[startLoc.i];
  const endSeg = segments[endLoc.i];

  if (startLoc.i === endLoc.i) {
    const before = xml.substring(0, startSeg.contentStart + startLoc.offsetInSegment);
    const after = xml.substring(endSeg.contentStart + endLoc.offsetInSegment);
    const newXml = before + placeholder + after;
    if (!wtTagsBalanced(newXml)) return null;
    return { newXml, strategy: "literal" };
  }

  const before = xml.substring(0, startSeg.contentStart);
  const newStartContent = startSeg.text.substring(0, startLoc.offsetInSegment) + placeholder;
  const middleRaw = xml.substring(startSeg.contentEnd, endSeg.contentStart);
  const middleStripped = middleRaw.replace(/(<w:t\b[^>]*>)[\s\S]*?(<\/w:t>)/g, "$1$2");
  const newEndContent = endSeg.text.substring(endLoc.offsetInSegment);
  const after = xml.substring(endSeg.contentEnd);
  const newXml = before + newStartContent + middleStripped + newEndContent + after;
  // Refuse a rewrite that would leave document.xml with unbalanced <w:t> tags —
  // returning null surfaces as a clean "couldn't inject" error rather than a
  // persisted DOCX that won't open in Word.
  if (!wtTagsBalanced(newXml)) return null;
  return {
    newXml,
    strategy: "cross_run",
  };
}

export function injectPlaceholder(
  docxBytes: Buffer | Uint8Array,
  selectedText: string,
  key: string,
  options: InjectOptions = {}
): InjectResult | InjectFailure {
  if (!selectedText || selectedText.trim().length === 0) {
    return { ok: false, error: "No text selected." };
  }
  if (!/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(key)) {
    return { ok: false, error: "Field key must start with a letter and contain only letters, digits, and underscores." };
  }

  const zip = new PizZip(docxBytes);
  const xmlFile = zip.file("word/document.xml");
  if (!xmlFile) {
    return { ok: false, error: "Uploaded DOCX is missing word/document.xml." };
  }
  let xml = xmlFile.asText();
  const placeholder = `{{${key}}}`;

  // First pass — must succeed at least once or the whole call is a failure.
  const first = injectOnceInXml(xml, selectedText, placeholder);
  if (!first) {
    return {
      ok: false,
      error: "Could not find the selected text in the document. Try selecting a shorter span, or just the plain text portion (not whitespace at the ends).",
    };
  }
  xml = first.newXml;
  let lastStrategy: "literal" | "cross_run" = first.strategy;
  let replacements = 1;

  // Replace-all loop: keep injecting until no more matches. Bounded by 500
  // iterations as a sanity cap — way more than any sane template would have.
  if (options.replaceAll) {
    while (replacements < 500) {
      const next = injectOnceInXml(xml, selectedText, placeholder);
      if (!next) break;
      xml = next.newXml;
      lastStrategy = next.strategy;
      replacements += 1;
    }
  }

  zip.file("word/document.xml", xml);
  return {
    ok: true,
    newBytes: zip.generate({ type: "uint8array" }) as Uint8Array,
    strategy: lastStrategy,
    replacements,
  };
}

/** Reverse of injectPlaceholder: finds every occurrence of {{key}} in the
 *  DOCX XML and replaces it with the original highlighted text (XML-escaped).
 *  Used by the visual editor's "remove field" action so other {{fields}} that
 *  are still active remain untouched — unlike fillTemplateBytes which would
 *  replace ALL placeholders and erase unspecified ones. */
export function ejectPlaceholder(
  docxBytes: Uint8Array,
  key: string,
  originalText: string
): Uint8Array {
  const zip = new PizZip(docxBytes);
  const xmlFile = zip.file("word/document.xml");
  if (!xmlFile) return docxBytes; // nothing to do
  const xml = xmlFile.asText();
  const placeholder = `{{${key}}}`;
  const escaped = escXml(originalText);
  const newXml = xml.split(placeholder).join(escaped);
  zip.file("word/document.xml", newXml);
  return zip.generate({ type: "uint8array" }) as Uint8Array;
}
