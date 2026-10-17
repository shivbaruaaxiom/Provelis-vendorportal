import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

// Sending hits the email provider per vendor, so allow a generous timeout.
const SEND_TIMEOUT_MS = 120_000;

export async function POST(request: Request) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  let response: Response;
  try {
    response = await fetchBackendFromServer(
      '/api/v1/axiom/sourcing/outreach/send',
      { method: 'POST', body: JSON.stringify(body ?? {}) },
      token,
      SEND_TIMEOUT_MS
    );
  } catch (error) {
    const isTimeout = error instanceof DOMException && error.name === 'AbortError';
    return NextResponse.json(
      {
        detail: isTimeout
          ? 'Outreach is still sending. Check the outreach log in a moment.'
          : 'Failed to send vendor outreach.',
      },
      { status: isTimeout ? 202 : 502 }
    );
  }

  const payload = await response.json().catch(() => ({ detail: 'Failed to send vendor outreach.' }));
  return NextResponse.json(payload, { status: response.status });
}
