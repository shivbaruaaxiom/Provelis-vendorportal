/**
 * Sends ACA emails (invite links, signing links, executed-copy delivery,
 * amendment notices) through the portal's internal FastAPI endpoint, which uses
 * the portal's existing Microsoft Graph sender. Replaces ACA's standalone Resend
 * integration so the whole portal is on one email system. System-key authed.
 *
 * Non-throwing: returns a result object. Email is best-effort across ACA — a
 * failure is logged by the caller, never fatal to signing/invite creation.
 */
const BACKEND_BASE_URL = process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://127.0.0.1:8000";

export interface AcaEmailAttachment {
  name: string;
  contentType: string;
  bytes: Buffer | Uint8Array;
}

export interface AcaEmailInput {
  to: string;
  toName?: string;
  subject: string;
  html: string;
  text?: string;
  attachment?: AcaEmailAttachment;
}

export interface AcaEmailResult {
  ok: boolean;
  status: number;
  error?: string;
}

export async function sendAcaEmail(input: AcaEmailInput): Promise<AcaEmailResult> {
  const key = process.env.ACA_SYSTEM_KEY;
  if (!key) {
    console.warn("[aca/email] ACA_SYSTEM_KEY not set — skipping email send to", input.to);
    return { ok: false, status: 0, error: "system key not configured" };
  }

  const body = {
    to_email: input.to,
    to_name: input.toName ?? "",
    subject: input.subject,
    html: input.html,
    text: input.text ?? null,
    attachment: input.attachment
      ? {
          name: input.attachment.name,
          content_type: input.attachment.contentType,
          data_base64: Buffer.from(input.attachment.bytes).toString("base64"),
        }
      : null,
  };

  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/v1/internal/aca/send-email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-System-Key": key },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return { ok: false, status: res.status, error: text.slice(0, 300) };
    }
    return { ok: true, status: res.status };
  } catch (err) {
    return { ok: false, status: 0, error: (err as Error).message };
  }
}
