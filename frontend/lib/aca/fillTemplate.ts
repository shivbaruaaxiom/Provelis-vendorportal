import PizZip from "pizzip";
import path from "path";
import fs from "fs";

export interface TemplateData {
  companyName: string;
  stateOfIncorporation: string;
  fein: string;
  dateOfIncorporation: string;
  address: string;
  yearOfIncorporation: string;
  ssaNumber: string;
  signatoryName: string;
  signatoryTitle: string;
  // Date the agreement is executed — auto-filled with today's date at signing time.
  // Separate from dateOfIncorporation (the company's founding date).
  agreementDate: string;
  // When provided, the 23-underscore signature lines are replaced in-document.
  // supplierSignature = supplier's typed name; axiomSignature = Mohit's typed name.
  supplierSignature?: string;
  axiomSignature?: string;
}

function escXml(s: string) {
  return s
    // L-54: Strip XML-illegal control characters before escaping. Characters in the ranges
    // 0x00–0x08, 0x0B, 0x0C, 0x0E–0x1F, and 0x7F are forbidden in XML 1.0 text. A supplier
    // submitting a company name or address containing these bytes would produce non-conformant
    // OOXML that Word and docx-preview parsers may reject or misrender. Tab (\x09), newline
    // (\x0A), and carriage return (\x0D) are valid XML characters and are left intact.
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function fillTemplate(data: TemplateData): Buffer {
  const templatePath = path.join(process.cwd(), "templates", "ssa-template.docx");
  const templateBuffer = fs.readFileSync(templatePath);

  const zip = new PizZip(templateBuffer);
  let xml = zip.file("word/document.xml")!.asText();

  // SSA sequence number — appears twice: header (-________) and body (-________)
  xml = xml.replace(/-________/g, `-${escXml(data.ssaNumber)}`);

  // Company name — appears twice (header paragraph + signature block)
  xml = xml.replace(/Company Name, Inc\.\/LLC\./g, escXml(data.companyName));

  // State of incorporation — exactly 13 underscores, not part of a longer run.
  // Negative lookbehind prevents matching the tail of the 40-underscore address
  // placeholder or the 23-underscore signature lines.
  // The next XML run begins with "State Corporation" (no leading gap) and the
  // <w:t> holding these underscores has no xml:space="preserve", so XML
  // normalization strips a trailing regular space. Use NBSP so the gap survives.
  xml = xml.replace(/(?<!_)_____________(?!_)/g, escXml(data.stateOfIncorporation) + " ");

  // FEIN — first occurrence is a single run "##-#######"
  xml = xml.replace(/##-#######/g, escXml(data.fein));
  // Second occurrence at the bottom is split across two runs by a <w:proofErr/>:
  // run1 contains "##", run2 contains "-#######". After the global replace above
  // only these split fragments remain, so target them precisely by their full <w:t> content.
  // L-35: Added g flag — same class of defect as L-12/L-19. In the current template only
  // one split-run pair exists, but if the DOCX is regenerated and produces two such pairs
  // only the first would be replaced without g, leaving raw "##" / "-#######" in the document.
  xml = xml.replace(/(<w:t>)##(<\/w:t>)/g, `$1${escXml(data.fein.slice(0, 2))}$2`);
  xml = xml.replace(/(<w:t>)-#######(<\/w:t>)/g, `$1-${escXml(data.fein.slice(3))}$2`);

  // Date — split across two XML runs: "XX/XX/20XY" where the last digit is in a separate run.
  // M-12: Use \d instead of hardcoded "6" so the match remains valid when the template is
  // regenerated for a different year (e.g. 2027 → the second run would contain "7"). The
  // matched digit is consumed but not captured; the full date replaces the first run.
  // L-36: Added g flag — same class of defect as L-12/L-19/L-35. In the current template
  // exactly one such split pair exists, so behaviour is identical with or without g, but
  // if the DOCX is regenerated and produces two split occurrences only the first would be
  // replaced without g, leaving a raw "XX/XX/…" placeholder in the executed agreement.
  // L-57: Changed hardcoded "202" prefix to "\d{3}" — the original M-12 fix only made the
  // LAST year digit flexible (\d) while the first three digits (202) were still literal.
  // For a 2030+ template DOCX the XML run would contain "XX/XX/203" + digit; the old pattern
  // would not match, triggering the L-39 post-fill assertion and blocking all signings until
  // a code fix was deployed. Using \d{3} matches any three-digit year prefix (202, 203, …).
  // Agreement execution date — always today's date, auto-filled at signing time.
  xml = xml.replace(
    /(>)XX\/XX\/\d{3}(<\/w:t><\/w:r><w:r[^>]*><w:rPr><w:color[^<]*<\/w:rPr><w:t>)\d/g,
    `$1${escXml(data.agreementDate)}$2`
  );

  // Corporate address (40 underscores) — L-19: g flag added for consistency; replaces all
  // occurrences in case the template ever contains the placeholder more than once.
  xml = xml.replace(/________________________________________/g, escXml(data.address));

  // Year of IT services (#### placeholder in section f) — global flag covers all occurrences
  xml = xml.replace(/####/g, escXml(data.yearOfIncorporation));

  // Signatory name
  xml = xml.replace(/First Name Last Name/g, escXml(data.signatoryName));

  // Signatory title — target only the tab+Title pattern in the signature block
  xml = xml.replace(
    /<w:tab\/>(<w:t>)Title(<\/w:t>)/g,
    `<w:tab/>$1${escXml(data.signatoryTitle)}$2`
  );

  // Signature lines — exactly 23 underscores each, one per party (supplier then Axiom).
  // Replace the entire wrapping <w:r> run so we can swap font + size + color to make
  // the signature look handwritten (script font, 18pt, ink blue) rather than plain
  // bold text. Only runs at sign-time; preview keeps the underscore placeholder.
  if (data.supplierSignature || data.axiomSignature) {
    let sigCount = 0;
    // Match the exact run wrapping each 23-underscore signature line. Both runs in
    // the template share this rPr (bold + black). Anchoring to the literal rPr
    // avoids a lazy [\s\S]*? accidentally spanning unrelated runs.
    const sigRunRe =
      /<w:r><w:rPr><w:b\/><w:bCs\/><w:color w:val="000000"\/><\/w:rPr><w:t>_{23}<\/w:t><\/w:r>/g;
    xml = xml.replace(sigRunRe, (match) => {
      sigCount++;
      const name =
        sigCount === 1 ? data.supplierSignature :
        sigCount === 2 ? data.axiomSignature : null;
      if (!name) return match;
      // Brush Script MT ships with macOS and with MS Office on Windows, so both
      // parties opening the signed DOCX in Word/Pages will see the script font.
      // w:cs covers complex-script fallback; sz 36 = 18pt half-points.
      return (
        `<w:r><w:rPr>` +
        `<w:rFonts w:ascii="Brush Script MT" w:hAnsi="Brush Script MT" w:cs="Brush Script MT"/>` +
        `<w:b/><w:bCs/>` +
        `<w:color w:val="1F3A6B"/>` +
        `<w:sz w:val="36"/><w:szCs w:val="36"/>` +
        `</w:rPr>` +
        `<w:t xml:space="preserve">${escXml(name)}</w:t>` +
        `</w:r>`
      );
    });
    // L-48: Assert both signature lines were replaced. sigRunRe anchors on the exact
    // <w:rPr> structure used by the template. If the template DOCX is regenerated with
    // a different run structure (e.g. extra rPr children, different w:color attribute),
    // sigRunRe matches 0 occurrences and both _{23} lines remain verbatim in the executed
    // agreement — invalidating the electronic signature entirely with no error thrown.
    if (sigCount !== 2) {
      throw new Error(
        `fillTemplate: expected 2 signature-line replacements, got ${sigCount} — ` +
        "template DOCX may have been regenerated with a different <w:rPr> structure on " +
        "the _{23} signature runs (check w:color, w:b, w:bCs attribute order or presence)"
      );
    }
  }

  // Change all red placeholder color to black so filled text is not red
  xml = xml.replace(/w:val="EE0000"/g, `w:val="000000"`);
  xml = xml.replace(/w:val="FF0000"/g, `w:val="000000"`);

  // L-39: Post-fill assertions — detect silently unreplaced critical placeholders.
  // If the template DOCX is regenerated and Word restructures a run so that a replacement
  // regex no longer matches, the raw placeholder would appear verbatim in executed agreements
  // with no error. Throwing here surfaces the defect immediately at signing/preview time.
  // Signature underscore lines (_{23}) are intentionally left unreplaced in preview renders
  // and are excluded from these checks.
  if (/XX\/XX\//.test(xml)) {
    throw new Error(
      "fillTemplate: agreement-date placeholder (XX/XX/) not replaced — " +
      "template DOCX may have been regenerated with a different XML run structure"
    );
  }
  if (/##-#######/.test(xml)) {
    throw new Error(
      "fillTemplate: FEIN placeholder (##-#######) not replaced — " +
      "template DOCX may have been regenerated with a different XML run structure"
    );
  }
  if (/Company Name, Inc\.\/LLC\./.test(xml)) {
    throw new Error(
      "fillTemplate: company name placeholder (Company Name, Inc./LLC.) not replaced — " +
      "template DOCX may have been regenerated or the placeholder text was changed"
    );
  }
  // M-22: Additional assertions — extend L-39 coverage to the remaining critical placeholders.
  // These are just as legally significant as date/FEIN/company name but were not covered by L-39.
  // state-of-incorporation (13 underscores not adjacent to other underscores):
  //   The negative lookbehind/lookahead mirrors the replacement regex and cannot false-positive
  //   against _{23} signature lines (23 > 13 means lookahead fires) or _{40} address runs (40 > 13).
  if (/(?<!_)_____________(?!_)/.test(xml)) {
    throw new Error(
      "fillTemplate: state-of-incorporation placeholder (_____________) not replaced — " +
      "template DOCX may have been regenerated with a different XML run structure"
    );
  }
  // corporate address (40 underscores):
  if (/________________________________________/.test(xml)) {
    throw new Error(
      "fillTemplate: address placeholder (40 underscores) not replaced — " +
      "template DOCX may have been regenerated or the placeholder length changed"
    );
  }
  // year of incorporation / IT services year (####):
  if (/####/.test(xml)) {
    throw new Error(
      "fillTemplate: year-of-incorporation placeholder (####) not replaced — " +
      "template DOCX may have been regenerated or the placeholder text was changed"
    );
  }
  // FEIN split-run fragments — the full ##-####### form is detected above.
  // These catch the case where the XML split-run regex no longer matches because the template
  // was regenerated with a different <w:proofErr/> run structure, leaving isolated fragments.
  if (/<w:t>##<\/w:t>/.test(xml)) {
    throw new Error(
      "fillTemplate: FEIN split-run fragment (<w:t>##</w:t>) not replaced — " +
      "template DOCX may have been regenerated with a different proofErr XML run structure"
    );
  }
  if (/<w:t>-#######<\/w:t>/.test(xml)) {
    throw new Error(
      "fillTemplate: FEIN split-run fragment (<w:t>-#######</w:t>) not replaced — " +
      "template DOCX may have been regenerated with a different proofErr XML run structure"
    );
  }
  // L-41: Assertions for SSA number, signatory name, and signatory title placeholders.
  // These fields appear in the signature block and are legally operative; a silently unreplaced
  // placeholder in the executed agreement is a legal defect.
  if (/-________/.test(xml)) {
    throw new Error(
      "fillTemplate: SSA number placeholder (-________) not replaced — " +
      "template DOCX may have been regenerated with a different placeholder or XML run structure"
    );
  }
  // Edge case: if signatoryName is literally "First Name Last Name" this fires incorrectly.
  // In practice this is impossible — validated presence ensures a real name was supplied.
  if (/First Name Last Name/.test(xml)) {
    throw new Error(
      "fillTemplate: signatory name placeholder (First Name Last Name) not replaced — " +
      "template DOCX may have been regenerated with a different placeholder text"
    );
  }
  // The title pattern is an XML-level match: <w:tab/> immediately followed by <w:t>Title</w:t>.
  // If signatoryTitle is literally "Title" this would fire after replacement; treat as an
  // impossible edge case (no real title is the generic word "Title").
  if (/<w:tab\/><w:t>Title<\/w:t>/.test(xml)) {
    throw new Error(
      "fillTemplate: signatory title placeholder (<w:tab/><w:t>Title</w:t>) not replaced — " +
      "template DOCX may have been regenerated with a different XML run structure around the title field"
    );
  }

  zip.file("word/document.xml", xml);

  // Footer — replace "MSA-SSA-________" with the actual AGT-SSA number and fix color
  // L-42: Warn if footer file is absent (SSA number in footer will be blank).
  // Assert that the replacement succeeded so a regenerated template doesn't silently keep
  // the wrong document number in every executed agreement's footer.
  const footerFile = zip.file("word/footer1.xml");
  if (footerFile) {
    let footer = footerFile.asText();
    footer = footer.replace(/MSA-SSA-________/g, `AGT-SSA-${escXml(data.ssaNumber)}`);
    footer = footer.replace(/w:val="EE0000"/g, `w:val="000000"`);
    footer = footer.replace(/w:val="FF0000"/g, `w:val="000000"`);
    zip.file("word/footer1.xml", footer);
    // L-42: Assert footer placeholder was actually replaced
    if (/MSA-SSA-________/.test(footer)) {
      throw new Error(
        "fillTemplate: footer SSA number placeholder (MSA-SSA-________) not replaced — " +
        "template DOCX footer may have been regenerated with a different placeholder"
      );
    }
  } else {
    // L-42: Log a warning — footer absent means SSA number is missing from the document footer.
    console.warn(
      "[fillTemplate] word/footer1.xml not found in template DOCX — " +
      "footer SSA number replacement skipped; template DOCX may need to be re-examined"
    );
  }

  return Buffer.from(zip.generate({ type: "nodebuffer" }));
}
