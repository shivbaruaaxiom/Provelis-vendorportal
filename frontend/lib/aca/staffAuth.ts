import { getSession } from "@/lib/server-session";

/**
 * Portal-session-backed replacement for ACA's former Clerk + bypass-cookie +
 * staff_allowlist gate. An "actor" is any authenticated Axiom internal user
 * (portal_role === "axiom"); their email is the attribution recorded in audit
 * events. The vestigial aca_staff_allowlist table is no longer consulted.
 *
 * Signatures are unchanged so the template/staff API routes that import
 * resolveActorEmail / requireAdmin keep working without edits.
 */
export async function resolveActorEmail(): Promise<string | null> {
  const session = await getSession();
  if (session && session.role === "axiom") return session.email;
  return null;
}

export async function requireAdmin(): Promise<
  { ok: true; actor: string } | { ok: false; status: number; error: string }
> {
  // Template management was ACA's "admin" tier. In the portal any internal user
  // is authorized; tighten to a specific InternalUser role here if needed later.
  const actor = await resolveActorEmail();
  if (!actor) return { ok: false, status: 401, error: "Unauthorized" };
  return { ok: true, actor };
}
