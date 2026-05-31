import { NextResponse } from 'next/server';
import { AUTH_TOKEN_COOKIE_NAME } from '@/lib/session';
import { BackendTimeoutError, fetchBackendFromServer } from '@/lib/server-backend';

export async function POST(request: Request) {
  const body = await request.json();
  let response: Response;

  try {
    response = await fetchBackendFromServer('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  } catch (error) {
    const detail =
      error instanceof BackendTimeoutError
        ? 'Login request timed out. Please try again.'
        : 'Login service is unavailable. Please try again.';
    return NextResponse.json(
      { detail },
      { status: 502 },
    );
  }

  const payload = await parseJsonSafely<{
    access_token: string;
    expires_in: number;
    user: {
      portal_role: 'vendor' | 'axiom';
    };
    detail?: string;
  } | { detail?: string }>(response);

  if (!response.ok) {
    return NextResponse.json(
      {
        detail:
          (payload as { detail?: string } | null)?.detail ||
          'Sign in failed. Please verify your credentials and try again.',
      },
      { status: response.status }
    );
  }

  const loginPayload = payload as
    | {
        access_token: string;
        expires_in: number;
        user: { portal_role: 'vendor' | 'axiom' };
      }
    | null;

  if (!loginPayload?.access_token || !loginPayload.user?.portal_role) {
    return NextResponse.json(
      { detail: 'Login service returned an invalid response. Please try again.' },
      { status: 502 }
    );
  }

  const normalizedPayload = loginPayload as {
    access_token: string;
    expires_in: number;
    user: { portal_role: 'vendor' | 'axiom' };
  };

  const nextResponse = NextResponse.json({
    portal_role: normalizedPayload.user.portal_role,
  });
  nextResponse.cookies.set(AUTH_TOKEN_COOKIE_NAME, normalizedPayload.access_token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: normalizedPayload.expires_in,
  });

  return nextResponse;
}

async function parseJsonSafely<T>(response: Response): Promise<T | null> {
  const text = await response.text();
  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}
