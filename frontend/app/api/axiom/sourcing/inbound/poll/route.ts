import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

// Hits the MS Graph mailbox per call, so allow a generous timeout.
const POLL_TIMEOUT_MS = 120_000;

export async function POST() {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  let response: Response;
  try {
    response = await fetchBackendFromServer(
      '/api/v1/axiom/sourcing/inbound/poll',
      { method: 'POST' },
      token,
      POLL_TIMEOUT_MS
    );
  } catch (error) {
    const isTimeout = error instanceof DOMException && error.name === 'AbortError';
    return NextResponse.json(
      { detail: isTimeout ? 'Reply check is still running.' : 'Failed to check for replies.' },
      { status: isTimeout ? 202 : 502 }
    );
  }

  const payload = await response.json().catch(() => ({ detail: 'Failed to check for replies.' }));
  return NextResponse.json(payload, { status: response.status });
}
