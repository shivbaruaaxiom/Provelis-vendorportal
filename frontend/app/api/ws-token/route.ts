import { NextResponse } from 'next/server';
import {
  fetchBackendFromServer,
  getAuthTokenFromCookies,
} from '@/lib/server-backend';

/**
 * Exchanges the httpOnly session cookie for a short-lived, audience-scoped
 * WebSocket ticket. The long-lived access token never leaves the server —
 * only the 30-second ticket is ever exposed to client JavaScript, so an XSS
 * compromise has a narrow window and can only abuse the WS channel.
 */
export async function GET() {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ ticket: null }, { status: 401 });
  }

  try {
    const response = await fetchBackendFromServer(
      '/api/v1/auth/ws-ticket',
      { method: 'POST' },
      token,
    );
    if (!response.ok) {
      return NextResponse.json({ ticket: null }, { status: response.status });
    }
    const body = (await response.json()) as {
      ticket: string;
      expires_in: number;
    };
    return NextResponse.json({
      ticket: body.ticket,
      expiresIn: body.expires_in,
    });
  } catch {
    return NextResponse.json({ ticket: null }, { status: 502 });
  }
}
