import { NextResponse } from "next/server";
import { pingDatabase } from "@/lib/aca/db";

// Production health probe.
//   * 200 with { ok: true, db: "ok" }    → instance is serving and DB reachable.
//   * 503 with { ok: false, db: "fail" } → DB connectivity broken; load balancer
//                                          should pull this instance out of rotation.
//
// Deliberately lightweight: no auth (the response carries no sensitive data),
// no caching, no DDL. Suitable for App Service / Netlify / generic uptime
// monitors. The route is force-dynamic because the DB ping must run on every
// hit — a cached 200 would defeat the purpose.

export const dynamic = "force-dynamic";

export async function GET() {
  const dbResult = await pingDatabase();
  if (!dbResult.ok) {
    return NextResponse.json(
      { ok: false, db: "fail", error: dbResult.error },
      { status: 503 }
    );
  }
  return NextResponse.json({ ok: true, db: "ok" });
}
