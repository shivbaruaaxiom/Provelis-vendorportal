/**
 * Posts an ACA-signed agreement to the portal's internal FastAPI endpoint, which
 * records it as an APPROVED compliance-document version (feeding the invoice
 * eligibility gate). Authenticated with a shared system key (ACA_SYSTEM_KEY), the
 * one place the ACA module talks to the Python backend rather than Postgres.
 *
 * Callers MUST treat failures as non-fatal: the signature is already legally
 * complete before this runs. Returns a result object instead of throwing.
 */
const BACKEND_BASE_URL = process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://127.0.0.1:8000";

export interface SignedAgreementHandoff {
  vendorId: string;
  agreementType?: string; // default "SSA"
  agreementNumber?: string | null;
  signedAt?: string | null; // ISO string
  documentSha256?: string | null;
  sourceSubmissionId?: number | null;
  fileName: string;
  contentType: string;
  fileBytes: Buffer | Uint8Array;
}

export interface HandoffResult {
  ok: boolean;
  status: number;
  documentId?: string;
  versionId?: string | null;
  error?: string;
}

export async function handoffSignedAgreement(input: SignedAgreementHandoff): Promise<HandoffResult> {
  const key = process.env.ACA_SYSTEM_KEY;
  if (!key) {
    console.warn("[aca/compliance-handoff] ACA_SYSTEM_KEY not set — skipping compliance handoff");
    return { ok: false, status: 0, error: "system key not configured" };
  }

  const body = {
    vendor_id: input.vendorId,
    agreement_type: input.agreementType ?? "SSA",
    agreement_number: input.agreementNumber ?? null,
    signed_at: input.signedAt ?? null,
    document_sha256: input.documentSha256 ?? null,
    source_submission_id: input.sourceSubmissionId ?? null,
    file: {
      name: input.fileName,
      content_type: input.contentType,
      data_base64: Buffer.from(input.fileBytes).toString("base64"),
    },
  };

  try {
    const res = await fetch(
      `${BACKEND_BASE_URL}/api/v1/internal/compliance-documents/from-signed-agreement`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-System-Key": key },
        body: JSON.stringify(body),
      },
    );
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return { ok: false, status: res.status, error: text.slice(0, 300) };
    }
    const data = (await res.json().catch(() => ({}))) as { document_id?: string; version_id?: string | null };
    return { ok: true, status: res.status, documentId: data.document_id, versionId: data.version_id };
  } catch (err) {
    return { ok: false, status: 0, error: (err as Error).message };
  }
}
