import { redirect } from 'next/navigation';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';
import {
  getDefaultRouteForRole,
  SESSION_EXPIRED_REASON,
  type PortalProfile,
  type PortalRole,
} from '@/lib/session';

interface SessionResponse {
  user_type: 'internal' | 'vendor';
  portal_role: PortalRole;
  email: string;
  full_name: string;
  role: string;
  organization: string;
  title: string;
  vendor_id?: string | null;
  internal_user_id?: string | null;
}

export function buildLoginRedirectPath(nextPath?: string) {
  const params = new URLSearchParams({ reason: SESSION_EXPIRED_REASON });
  if (nextPath) {
    params.set('next', nextPath);
  }
  return `/auth/login?${params.toString()}`;
}

export function redirectToLogin(nextPath?: string): never {
  redirect(buildLoginRedirectPath(nextPath));
}

export async function requireAuthToken(nextPath?: string) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    redirectToLogin(nextPath);
  }
  return token;
}

export function redirectIfUnauthorizedResponse(response: Response, nextPath?: string) {
  if (response.status === 401) {
    redirectToLogin(nextPath);
  }
}

export async function getSession(): Promise<PortalProfile | null> {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return null;
  }

  let response: Response;
  try {
    response = await fetchBackendFromServer('/api/v1/auth/session/me', undefined, token);
  } catch {
    return null;
  }

  if (!response.ok) {
    return null;
  }

  const session = (await response.json()) as SessionResponse;
  return {
    role: session.portal_role,
    displayName: session.full_name,
    email: session.email,
    organization: session.organization,
    title: session.title,
    vendorId: session.vendor_id ?? undefined,
    internalUserId: session.internal_user_id ?? undefined,
  };
}

export async function requireSession(requiredRole?: PortalRole) {
  const session = await getSession();

  if (!session) {
    redirectToLogin();
  }

  if (requiredRole && session.role !== requiredRole) {
    redirect(getDefaultRouteForRole(session.role));
  }

  return session;
}
