import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

// Activities sync hits JobDiva per region and can pull a large window, so allow
// a generous timeout.
const SYNC_TIMEOUT_MS = 120_000;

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
      '/api/v1/axiom/sourcing/activities/sync',
      { method: 'POST', body: JSON.stringify(body ?? {}) },
      token,
      SYNC_TIMEOUT_MS
    );
  } catch (error) {
    const isTimeout = error instanceof DOMException && error.name === 'AbortError';
    return NextResponse.json(
      {
        detail: isTimeout
          ? 'Activity sync is still running. Refresh in a moment.'
          : 'Activity sync failed.',
      },
      { status: isTimeout ? 202 : 502 }
    );
  }

  const payload = await response.json().catch(() => ({ detail: 'Activity sync failed.' }));
  return NextResponse.json(payload, { status: response.status });
}
