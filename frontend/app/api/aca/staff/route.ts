import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { currentUser } from "@clerk/nextjs/server";
import {
  isStaffAllowlisted, listStaffAllowlist, addStaffMember, removeStaffMember, isStaffAdmin,
} from "@/lib/aca/db";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function resolveActor(): Promise<string | null> {
  // Prefer the actual Clerk user so audit trails attribute changes correctly.
  // If only the bypass cookie is present (Clerk session expired, env var
  // unset, etc.) we still accept it: the bypass cookie can only be issued to
  // an allowlisted user (per C-4), so its presence alone proves staff status.
  // Same fallback chain the dashboard uses in agreements/page.tsx — without
  // the literal "shiv.barua@axiomglobal.com" default, this route 401'd on
  // Azure whenever AXIOM_BYPASS_ACTOR_EMAIL wasn't configured.
  const cookieStore = await cookies();
  // Fail closed: only honor the bypass cookie when a non-empty secret is
  // actually configured. The previous `?? "granted"` default meant that with
  // the env var unset (as on some deploys), anyone could forge
  // `axiom_bypass=granted` and pass this gate with no Clerk session.
  const expectedBypass = process.env.AXIOM_BYPASS_COOKIE_SECRET;
  const bypassOk =
    Boolean(expectedBypass) &&
    cookieStore.get("axiom_bypass")?.value === expectedBypass;
  try {
    const user = await currentUser();
    const e = user?.primaryEmailAddress?.emailAddress ?? "";
    if (e && (await isStaffAllowlisted(e))) return e;
  } catch {
    // fall through
  }
  if (bypassOk) {
    return process.env.AXIOM_BYPASS_ACTOR_EMAIL ?? "shiv.barua@axiomglobal.com";
  }
  return null;
}

export async function GET() {
  const actor = await resolveActor();
  if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const members = await listStaffAllowlist();
  // Annotate each row with isAdmin so the client can hide the Remove button
  // for protected admin accounts (mohit / priya). The actor's own admin status
  // is returned separately so the client knows whether to show Remove at all.
  return NextResponse.json({
    actor,
    actorIsAdmin: isStaffAdmin(actor),
    members: members.map((m) => ({ ...m, isAdmin: isStaffAdmin(m.email) })),
  });
}

export async function POST(req: NextRequest) {
  const actor = await resolveActor();
  if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: { email?: string };
  try {
    body = (await req.json()) as { email?: string };
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  const email = (body.email ?? "").trim();
  if (!EMAIL_RE.test(email) || email.length > 254) {
    return NextResponse.json({ error: "Invalid email address" }, { status: 400 });
  }
  if (!email.toLowerCase().endsWith("@axiomglobal.com")) {
    return NextResponse.json(
      { error: "Only @axiomglobal.com emails can be added to the staff allowlist" },
      { status: 400 }
    );
  }

  await addStaffMember(email, actor);
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const actor = await resolveActor();
  if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Admin-only operation. Every other allowlisted user can ADD members but
  // not remove them — the admin set is defined in lib/db.ts (STAFF_ADMINS)
  // and is a hard-coded closed list, not a user-mutable role.
  if (!isStaffAdmin(actor)) {
    return NextResponse.json(
      { error: "Only admins can remove access" },
      { status: 403 }
    );
  }

  const url = new URL(req.url);
  const email = (url.searchParams.get("email") ?? "").trim();
  if (!email) {
    return NextResponse.json({ error: "Missing email parameter" }, { status: 400 });
  }

  // Admin accounts are immutable — neither admins nor anyone else can remove
  // them. Protects against admin self-lockout and one admin removing another.
  if (isStaffAdmin(email)) {
    return NextResponse.json(
      { error: "Admin accounts cannot be removed" },
      { status: 400 }
    );
  }

  // Belt-and-suspenders guard: even if STAFF_ADMINS is later expanded to allow
  // a non-admin actor through, we still refuse to wipe the last row.
  const members = await listStaffAllowlist();
  if (members.length <= 1) {
    return NextResponse.json(
      { error: "Cannot remove the last staff member" },
      { status: 400 }
    );
  }

  const removed = await removeStaffMember(email);
  if (!removed) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
