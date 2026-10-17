import { getSession } from "@/lib/server-session";
import type { PortalProfile } from "@/lib/session";

/**
 * ACA caller-authorization helpers, backed by the portal's own session
 * (getSession → backend /session/me) instead of ACA's former Clerk + bypass
 * cookie + staff_allowlist gate.
 *
 * Design principle (see plan): the portal SESSION authorizes navigation and row
 * creation; the SIGNING TOKEN authorizes the actual signature act. These helpers
 * are for the former — they must NOT be used to gate /api/aca/sign, which stays
 * token-gated so emailed-link signing works for logged-out vendors.
 */

export type AcaStaffActor = { email: string; internalUserId?: string };
export type AcaVendorActor = { email: string; vendorId: string };

type Authorized<T> = { ok: true; actor: T };
type Unauthorized = { ok: false; status: number; error: string };

/** Raw portal session for ACA server code (pages/route handlers). */
export async function getAcaSession(): Promise<PortalProfile | null> {
  return getSession();
}

/** Authorize an internal (Axiom staff) caller. */
export async function requireAcaStaff(): Promise<Authorized<AcaStaffActor> | Unauthorized> {
  const s = await getSession();
  if (!s) return { ok: false, status: 401, error: "Unauthorized" };
  if (s.role !== "axiom") return { ok: false, status: 403, error: "Internal access required" };
  return { ok: true, actor: { email: s.email, internalUserId: s.internalUserId } };
}

/** Authorize a logged-in vendor caller; actions are scoped to their vendorId. */
export async function requireAcaVendor(): Promise<Authorized<AcaVendorActor> | Unauthorized> {
  const s = await getSession();
  if (!s) return { ok: false, status: 401, error: "Unauthorized" };
  if (s.role !== "vendor" || !s.vendorId) {
    return { ok: false, status: 403, error: "Vendor access required" };
  }
  return { ok: true, actor: { email: s.email, vendorId: s.vendorId } };
}
