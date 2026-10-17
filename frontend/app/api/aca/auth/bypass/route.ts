import { NextResponse } from "next/server";
import { currentUser } from "@clerk/nextjs/server";
import { isStaffAllowlisted } from "@/lib/aca/db";

// C-4: The AXIOM_ACCESS_KEY validation path that previously lived here has been
// removed. The only legitimate caller is the post-OTP-login bootstrap from
// app/agreements/login/page.tsx, which already holds a valid Clerk session by
// the time it POSTs here — this route's only job now is to convert that Clerk
// session into the `axiom_bypass` cookie the staff routes look for, so the
// __session cookie race doesn't cause a `currentUser()` miss on the first
// dashboard render.
//
// Without the access-key branch, the bypass cookie can no longer be obtained
// without going through Clerk first; the legacy backdoor in production is
// closed.

export async function POST() {
  const user = await currentUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "no_session" }, { status: 401 });
  }
  const email = user.primaryEmailAddress?.emailAddress ?? "";
  // Allowlist replaces the previous `@axiomglobal.com` domain check.
  // Only emails in staff_allowlist (seeded with raman.sharma / mohit.arora /
  // jeff.go and extendable from the Team settings panel) can mint the bypass
  // cookie that gates every staff route.
  if (!(await isStaffAllowlisted(email))) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }

  // Fail closed: refuse to mint a bypass cookie unless a real secret is
  // configured. Minting the literal "granted" default made the cookie value
  // guessable, turning the staff gate into a no-op. Authenticated staff still
  // work via their Clerk session in resolveActor(); this cookie is only a
  // fallback for the __session cookie race.
  const cookieValue = process.env.AXIOM_BYPASS_COOKIE_SECRET;
  if (!cookieValue) {
    return NextResponse.json(
      { ok: false, error: "bypass_not_configured" },
      { status: 503 }
    );
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set("axiom_bypass", cookieValue, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    // H-12 (companion fix): strict same-site closes the cross-origin POST
    // attack surface on staff routes that authenticate via this cookie.
    sameSite: "strict",
    path: "/",
    maxAge: 60 * 60 * 24 * 3,
  });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set("axiom_bypass", "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
  return res;
}
