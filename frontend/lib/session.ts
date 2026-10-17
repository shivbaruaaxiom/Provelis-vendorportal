export type PortalRole = 'vendor' | 'axiom';

export interface PortalProfile {
  role: PortalRole;
  displayName: string;
  email: string;
  organization: string;
  title: string;
  // Identifiers threaded through for the ACA e-signature module: vendorId scopes
  // a logged-in vendor's agreements; internalUserId attributes staff actions.
  // Both come straight from the backend /session/me payload.
  vendorId?: string;
  internalUserId?: string;
}

export const AUTH_TOKEN_COOKIE_NAME = 'vp_auth_token';
export const SESSION_EXPIRED_REASON = 'session-expired';
// Clerk authenticated the user, but no linked portal user exists in our DB
// (strict linking). Shown on the login page after a rejected Clerk sign-in.
export const NOT_PROVISIONED_REASON = 'not-provisioned';

export const publicAuthPaths = [
  '/auth/login',
  '/auth/signup',
  '/auth/forgot-password',
  '/auth/reset-password',
  '/auth/verify-email',
] as const;

export function isPortalRole(value: string | undefined | null): value is PortalRole {
  return value === 'vendor' || value === 'axiom';
}

export function getDefaultRouteForRole(role: PortalRole) {
  return role === 'vendor' ? '/vendor/dashboard' : '/axiom/dashboard';
}

export function getRoleLabel(role: PortalRole) {
  return role === 'vendor' ? 'Vendor Workspace' : 'Axiom Internal Workspace';
}

export function mapLegacyRoute(pathname: string) {
  const exactRouteMap: Record<string, string> = {
    '/dashboard': '/vendor/dashboard',
    '/work-orders': '/vendor/open-weeks',
    '/documents': '/vendor/create-invoice',
    '/invoices': '/vendor/invoice-status',
    '/tickets': '/vendor/tickets',
    '/welcome': '/vendor/dashboard',
    '/admin/dashboard': '/axiom/dashboard',
    '/admin/exceptions': '/axiom/invoice-review',
    '/admin/submissions': '/axiom/invoice-review',
    '/admin/vendors': '/axiom/dashboard',
    '/admin/analytics': '/axiom/dashboard',
    '/admin/invoices': '/axiom/invoice-review',
    '/admin/approved': '/axiom/invoice-review',
  };

  if (exactRouteMap[pathname]) {
    return exactRouteMap[pathname];
  }

  if (pathname.startsWith('/tickets/')) {
    return '/vendor/tickets';
  }

  return null;
}
