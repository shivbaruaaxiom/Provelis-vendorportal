import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function GET() {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const response = await fetchBackendFromServer(
    '/api/v1/axiom/sourcing/requirements',
    { method: 'GET' },
    token
  );

  const rawBody = (await response.text()).trim();
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';

  if (!rawBody) {
    return NextResponse.json(
      { requirements: [], summary: { total: 0, total_openings: 0, total_fills: 0, underfilled: 0 } },
      { status: response.status }
    );
  }

  if (contentType.includes('application/json')) {
    try {
      return NextResponse.json(JSON.parse(rawBody) as unknown, { status: response.status });
    } catch {
      return NextResponse.json(
        { detail: 'Failed to parse job requirements.' },
        { status: response.status }
      );
    }
  }

  return NextResponse.json(
    { detail: rawBody || response.statusText || 'Failed to load job requirements.' },
    { status: response.status }
  );
}
