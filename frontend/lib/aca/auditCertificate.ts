import PizZip from "pizzip";

export interface AuditCertData {
  agreementId: number;
  ssaNumber: string;
  signerName: string;
  signerEmail: string;
  signerTitle: string;
  companyName: string;
  signedAt: string;       // ISO UTC
  ipAddress: string;
  userAgent: string;
  consentText: string;
  documentSha256: string;
  finalAuditHash: string;
}

function esc(s: string): string {
  return s
    // L-124: Strip XML-illegal control characters before escaping — same class as L-54 in
    // fillTemplate.ts's escXml(). Characters in ranges 0x00–0x08, 0x0B, 0x0C, 0x0E–0x1F,
    // and 0x7F are forbidden in XML 1.0. Values passed through esc() include the signer's
    // typed name (browser-controlled), the HTTP User-Agent header (attacker-controlled), and
    // the consent text (which embeds the typed name). A control character in any of these
    // fields would produce non-conformant OOXML that Word and validators may reject or
    // misrender, potentially making the signed agreement and its audit certificate unusable.
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function row(label: string, value: string): string {
  return `<w:p>
    <w:pPr><w:spacing w:after="80"/></w:pPr>
    <w:r><w:rPr><w:b/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr>
      <w:t xml:space="preserve">${esc(label)}: </w:t>
    </w:r>
    <w:r><w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr>
      <w:t xml:space="preserve">${esc(value)}</w:t>
    </w:r>
  </w:p>`;
}

export function appendAuditCertificate(docxBuffer: Buffer, data: AuditCertData): Buffer {
  const zip = new PizZip(docxBuffer);
  let xml = zip.file("word/document.xml")!.asText();

  const certXml = `
<w:p><w:r><w:br w:type="page"/></w:r></w:p>
<w:p>
  <w:pPr><w:jc w:val="center"/><w:spacing w:before="0" w:after="200"/></w:pPr>
  <w:r><w:rPr><w:b/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr>
    <w:t>ELECTRONIC SIGNATURE AUDIT CERTIFICATE</w:t>
  </w:r>
</w:p>
<w:p>
  <w:pPr><w:jc w:val="center"/><w:spacing w:after="120"/></w:pPr>
  <w:r><w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/><w:color w:val="555555"/></w:rPr>
    <w:t>This certificate is the electronic signature audit trail for the agreement below.</w:t>
  </w:r>
</w:p>
<w:p><w:pPr><w:spacing w:after="80"/></w:pPr></w:p>
${row("Agreement ID", String(data.agreementId))}
${row("SSA Number", `AGT-SSA-${data.ssaNumber}`)}
${row("Company", data.companyName)}
${row("Signer Name", data.signerName)}
${row("Signer Title", data.signerTitle)}
${row("Signer Email", data.signerEmail)}
${row("Signed At (UTC)", data.signedAt)}
${row("IP Address", data.ipAddress)}
${row("User Agent", data.userAgent)}
<w:p><w:pPr><w:spacing w:after="120"/></w:pPr></w:p>
<w:p>
  <w:pPr><w:spacing w:after="60"/></w:pPr>
  <w:r><w:rPr><w:b/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr>
    <w:t>Consent Text (verbatim as shown to signer):</w:t>
  </w:r>
</w:p>
<w:p>
  <w:pPr><w:ind w:left="360"/><w:spacing w:after="120"/></w:pPr>
  <w:r><w:rPr><w:i/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr>
    <w:t xml:space="preserve">${esc(data.consentText)}</w:t>
  </w:r>
</w:p>
<w:p><w:pPr><w:spacing w:after="120"/></w:pPr></w:p>
${row("Document SHA-256", data.documentSha256)}
${row("Final Audit Chain Hash", data.finalAuditHash)}
<w:p><w:pPr><w:spacing w:after="160"/></w:pPr></w:p>
<w:p>
  <w:pPr><w:jc w:val="center"/></w:pPr>
  <w:r><w:rPr><w:sz w:val="16"/><w:szCs w:val="16"/><w:color w:val="888888"/></w:rPr>
    <w:t xml:space="preserve">The Document SHA-256 hash above is computed over the signed agreement bytes before this certificate was appended, and can be used to independently verify the agreement content was not modified after signing. The Final Audit Chain Hash is the SHA-256 of the chained audit event log ending at document finalization.</w:t>
  </w:r>
</w:p>`;

  // L-125: Assert that </w:body> was found before the replace. If the DOCX XML is ever
  // malformed or uses a different namespace structure such that </w:body> does not appear,
  // the replace is a silent no-op: xml is unchanged, the cert is not appended, and the
  // function returns the original document without error. The sign route would store a
  // cert-less document (still hashed correctly) but missing the ESIGN audit trail page.
  // Throwing on a no-op match surfaces the failure via the M-18 try/catch in the sign route,
  // which returns a descriptive 500 rather than a false-success with an incomplete document.
  // The L-39/M-22 assertion series in fillTemplate applies the same defensive pattern.
  const xmlBefore = xml;
  xml = xml.replace(/<\/w:body>/, `${certXml}\n</w:body>`);
  if (xml === xmlBefore) {
    throw new Error(
      "appendAuditCertificate: </w:body> not found in word/document.xml — " +
      "audit certificate was not appended; the DOCX template may use a different XML structure"
    );
  }
  zip.file("word/document.xml", xml);
  return Buffer.from(zip.generate({ type: "nodebuffer" }));
}
