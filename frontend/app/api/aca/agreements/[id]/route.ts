import { NextRequest, NextResponse } from "next/server";
import { getPdf, ensureTable, logAuditEvent, getLastAuditEventHash } from "@/lib/aca/db";
import { computeEventHash, extractClientIp, type AuditEventPayload } from "@/lib/aca/audit";
import { requireAcaStaff } from "@/lib/aca/sign-auth";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // Staff-only: downloading an executed agreement is an internal action.
  const auth = await requireAcaStaff();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  await ensureTable();
  const { id } = await params;
  const numId = Number(id);
  const result = await getPdf(numId);

  if (!result) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const isDocx = result.filename.endsWith(".docx");
  const contentType = isDocx
    ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    : "application/pdf";

  // Log pdf_downloaded audit event (fire-and-forget, don't block the download)
  const actorEmail = auth.actor.email;
  const ip = extractClientIp(req.headers);
  const ua = req.headers.get("user-agent") ?? "unknown";
  const now = new Date();

  const prevHash = await getLastAuditEventHash(numId).catch(() => null);
  const payload: AuditEventPayload = {
    eventType: "pdf_downloaded",
    agreementId: numId,
    inviteId: null,
    actorEmail,
    actorRole: "axiom",
    ipAddress: ip,
    userAgent: ua,
    eventTimestamp: now.toISOString(),
    metadata: { filename: result.filename },
  };
  const eventHash = computeEventHash(prevHash, payload);
  logAuditEvent({
    agreementId: numId,
    inviteId: null,
    eventType: "pdf_downloaded",
    actorEmail,
    actorRole: "axiom",
    ipAddress: ip,
    userAgent: ua,
    eventTimestamp: now,
    metadata: { filename: result.filename },
    previousEventHash: prevHash,
    eventHash,
  }).catch(() => {});

  return new NextResponse(result.data as unknown as BodyInit, {
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${result.filename}"`,
      "Content-Length": String(result.data.length),
    },
  });
}
