import { redirect } from 'next/navigation';

import { getSession } from '@/lib/server-session';
import {
  getDefaultRouteForRole,
  NOT_PROVISIONED_REASON,
} from '@/lib/session';

/**
 * Landing point after a Clerk sign-in.
 *
 * getSession() calls the backend /session/me with the Clerk-issued token
 * (resolved via the Clerk-aware getAuthTokenFromCookies chokepoint). The
 * backend dual-verify maps the Clerk subject to our DB user and returns the
 * portal profile. From there:
 *   - linked user  -> redirect to their role dashboard,
 *   - not linked   -> back to login with a clear "not provisioned" message
 *     (strict linking: a valid Clerk login without a DB user is denied).
 */
export default async function PostLoginPage() {
  const session = await getSession();

  if (!session) {
    redirect(`/auth/login?reason=${NOT_PROVISIONED_REASON}`);
  }

  redirect(getDefaultRouteForRole(session.role));
}
