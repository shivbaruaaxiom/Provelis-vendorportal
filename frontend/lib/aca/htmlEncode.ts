/**
 * L-127: Shared HTML entity encoder — extracted from the two independent implementations
 * that existed in app/api/sign/[id]/route.ts (as `he()`) and
 * app/api/submit-metadata/route.ts (as `escHtml()`).  The two functions were
 * character-for-character identical but maintained separately.  Centralising here
 * means any future extension (e.g. encoding single-quotes for attribute contexts)
 * only needs to happen in one place and cannot diverge between the two routes.
 */
export function escHtml(s: string): string {
  return s
    // L-132: Strip XML-illegal control characters before HTML-escaping — mirroring the
    // L-54 fix applied to escXml() in fillTemplate.ts and the L-124 fix applied to esc()
    // in auditCertificate.ts. Characters in ranges 0x00–0x08, 0x0B, 0x0C, 0x0E–0x1F,
    // and 0x7F are not valid in HTML 4/XML; while HTML5 parsers are generally more
    // forgiving than XML parsers, some email clients apply stricter parsing and may
    // misrender or truncate content on encountering control characters. Tab (0x09),
    // newline (0x0A), and carriage return (0x0D) are valid and are preserved.
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
