import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

// Syncing hits the live JobDiva API (and can pull hundreds of jobs per region),
// so allow a generous timeout like other long-running Axiom actions.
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
      '/api/v1/axiom/sourcing/requirements/sync',
      { method: 'POST', body: JSON.stringify(body ?? {}) },
      token,
      SYNC_TIMEOUT_MS
    );
  } catch (error) {
    const isTimeout = error instanceof DOMException && error.name === 'AbortError';
    return NextResponse.json(
      {
        detail: isTimeout
          ? 'JobDiva sync is still running. Refresh in a moment to see new jobs.'
          : 'JobDiva sync failed.',
      },
      { status: isTimeout ? 202 : 502 }
    );
  }

  const rawBody = (await response.text()).trim();
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';

  if (!rawBody) {
    return NextResponse.json({ detail: 'JobDiva sync failed.' }, { status: response.status });
  }

  if (contentType.includes('application/json')) {
    try {
      return NextResponse.json(JSON.parse(rawBody) as unknown, { status: response.status });
    } catch {
      return NextResponse.json({ detail: 'JobDiva sync failed.' }, { status: response.status });
    }
  }

  return NextResponse.json(
    { detail: rawBody || response.statusText || 'JobDiva sync failed.' },
    { status: response.status }
  );
}
