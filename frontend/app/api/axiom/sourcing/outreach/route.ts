import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function GET() {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }
  const response = await fetchBackendFromServer(
    '/api/v1/axiom/sourcing/outreach',
    { method: 'GET' },
    token
  );
  const rawBody = (await response.text()).trim();
  if (!rawBody) {
    return NextResponse.json(
      { items: [], total: 0, sent: 0, failed: 0, skipped: 0, vendors_contacted: 0 },
      { status: response.status }
    );
  }
  try {
    return NextResponse.json(JSON.parse(rawBody) as unknown, { status: response.status });
  } catch {
    return NextResponse.json({ detail: 'Failed to parse outreach log.' }, { status: response.status });
  }
}
