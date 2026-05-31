import { NextResponse } from 'next/server';
import { AUTH_TOKEN_COOKIE_NAME } from '@/lib/session';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function POST() {
  const token = await getAuthTokenFromCookies();

  if (token) {
    try {
      await fetchBackendFromServer('/api/v1/auth/logout', { method: 'POST' }, token);
    } catch {
      // Clear the local auth cookie even if the backend revocation request fails.
    }
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set(AUTH_TOKEN_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
  return response;
}
