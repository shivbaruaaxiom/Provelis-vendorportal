import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function GET() {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const response = await fetchBackendFromServer(
    '/api/v1/axiom/sourcing/activities',
    { method: 'GET' },
    token
  );

  const rawBody = (await response.text()).trim();
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';

  if (!rawBody) {
    return NextResponse.json(
      { activities: [], total: 0, stage_counts: [] },
      { status: response.status }
    );
  }

  if (contentType.includes('application/json')) {
    try {
      return NextResponse.json(JSON.parse(rawBody) as unknown, { status: response.status });
    } catch {
      return NextResponse.json(
        { detail: 'Failed to parse sourcing activities.' },
        { status: response.status }
      );
    }
  }

  return NextResponse.json(
    { detail: rawBody || response.statusText || 'Failed to load sourcing activities.' },
    { status: response.status }
  );
}
