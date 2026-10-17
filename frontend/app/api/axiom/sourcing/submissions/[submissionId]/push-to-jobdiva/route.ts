import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

// Creates a candidate + submittal in JobDiva, so allow a generous timeout.
const PUSH_TIMEOUT_MS = 120_000;

interface RouteContext {
  params: Promise<{ submissionId: string }>;
}

export async function POST(_request: Request, context: RouteContext) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const { submissionId } = await context.params;

  let response: Response;
  try {
    response = await fetchBackendFromServer(
      `/api/v1/axiom/sourcing/submissions/${encodeURIComponent(submissionId)}/push-to-jobdiva`,
      { method: 'POST' },
      token,
      PUSH_TIMEOUT_MS
    );
  } catch (error) {
    const isTimeout = error instanceof DOMException && error.name === 'AbortError';
    return NextResponse.json(
      {
        detail: isTimeout
          ? 'Push to JobDiva is still running. Refresh in a moment.'
          : 'Failed to push to JobDiva.',
      },
      { status: isTimeout ? 202 : 502 }
    );
  }

  const payload = await response.json().catch(() => ({ detail: 'Failed to push to JobDiva.' }));
  return NextResponse.json(payload, { status: response.status });
}
